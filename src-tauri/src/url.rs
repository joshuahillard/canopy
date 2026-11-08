pub(crate) fn hostport(url: &str) -> &str {
    url.split("://").nth(1).unwrap_or("").split('/').next().unwrap_or("")
}

pub(crate) fn host(url: &str) -> &str {
    let hp = hostport(url);
    match hp.strip_prefix('[') {
        Some(v6) => v6.split(']').next().unwrap_or(""),
        None => hp.split(':').next().unwrap_or(""),
    }
}

pub(crate) fn is_loopback(url: &str) -> bool {
    matches!(host(url).to_ascii_lowercase().as_str(), "127.0.0.1" | "localhost" | "::1")
}

pub(crate) fn url_encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

pub(crate) fn port_of(url: &str) -> u16 {
    let hp = hostport(url);
    if hp.is_empty() {
        return 8790;
    }
    let explicit = hp.rsplit_once(':').filter(|(h, _)| !h.contains(':') || h.ends_with(']')).and_then(|(_, p)| p.parse().ok());
    explicit.unwrap_or(if url.starts_with("https://") { 443 } else { 80 })
}

/// The links the page may hand to the system browser or app: the set web/src/safeHref.ts lets through.
pub(crate) fn opens_outside(u: &tauri::Url) -> bool {
    matches!(u.scheme(), "http" | "https" | "mailto") || (u.scheme() == "obsidian" && u.host_str() == Some("open"))
}

pub(crate) fn is_app_navigation(u: &tauri::Url, server: Option<&tauri::Url>) -> bool {
    server.is_some_and(|server| u.origin() == server.origin())
        || (u.scheme() == "tauri" && u.host_str() == Some("localhost"))
        || (u.scheme() == "http" && u.host_str() == Some("tauri.localhost"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_is_encoded() {
        assert_eq!(url_encode("ab-1_.~"), "ab-1_.~");
        assert_eq!(url_encode("a b&c"), "a%20b%26c");
    }

    #[test]
    fn loopback_is_the_whole_host_name() {
        for u in ["http://127.0.0.1:8790", "http://localhost", "http://LOCALHOST:8790/x", "http://[::1]:8790"] {
            assert!(is_loopback(u), "{u}");
        }
        for u in ["http://localhost.example.com:8790", "http://127.0.0.1.example.com:8790", "http://MAIN-PC:8790", "http://[::2]:8790"] {
            assert!(!is_loopback(u), "{u}");
        }
    }

    #[test]
    fn port_follows_the_url() {
        for (u, p) in [
            ("http://127.0.0.1:8790", 8790),
            ("http://127.0.0.1:9001/x", 9001),
            ("http://127.0.0.1", 80),
            ("https://host", 443),
            ("https://host:8443", 8443),
            ("http://[::1]:8790", 8790),
            ("http://[::1]", 80),
            ("https://[::1]", 443),
            ("", 8790),
        ] {
            assert_eq!(port_of(u), p, "{u}");
        }
    }

    #[test]
    fn titlebar_allows_every_loopback_form() {
        let cap = include_str!("../capabilities/titlebar.json");
        for u in ["http://127.0.0.1:*", "http://localhost:*", "http://[\\\\:\\\\:1]:*"] {
            assert!(cap.contains(u), "{u}");
        }
    }

    #[test]
    fn only_safe_links_leave_the_app() {
        for u in ["https://github.com/x", "http://127.0.0.1:8790/?chat=a", "mailto:a@b.c", "obsidian://open?vault=V&file=F"] {
            assert!(opens_outside(&u.parse().unwrap()), "{u}");
        }
        for u in ["file:///Applications/Calculator.app", "javascript:alert(1)", "obsidian://advanced-uri?x=1", "smb://host/share"] {
            assert!(!opens_outside(&u.parse().unwrap()), "{u}");
        }
    }

    #[test]
    fn navigation_stays_on_the_configured_server_or_loading_page() {
        for base in ["http://127.0.0.1:8790", "http://MAIN-PC:8790", "https://canopy.example.com"] {
            let server = base.parse().unwrap();
            for suffix in ["/", "/?chat=a", "/__canopy/update", "/settings#appearance"] {
                assert!(is_app_navigation(&format!("{base}{suffix}").parse().unwrap(), Some(&server)));
            }
            for external in ["https://github.com/x", "http://127.0.0.1:8791", "https://MAIN-PC:8790", "https://canopy.example.com.evil.test/__canopy/update", "mailto:a@b.c", "file:///tmp/x"] {
                assert!(!is_app_navigation(&external.parse().unwrap(), Some(&server)), "{external}");
            }
            for loading in ["tauri://localhost/index.html", "http://tauri.localhost/index.html"] {
                assert!(is_app_navigation(&loading.parse().unwrap(), Some(&server)), "{loading}");
                assert!(is_app_navigation(&loading.parse().unwrap(), None), "{loading}");
            }
        }
    }
}
