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
    hostport(url).rsplit(':').next().and_then(|p| p.parse::<u16>().ok()).unwrap_or(8790)
}

/// The links the page may hand to the system browser or app: the set web/src/safeHref.ts lets through.
pub(crate) fn opens_outside(u: &tauri::Url) -> bool {
    matches!(u.scheme(), "http" | "https" | "mailto") || (u.scheme() == "obsidian" && u.host_str() == Some("open"))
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
    fn only_safe_links_leave_the_app() {
        for u in ["https://github.com/x", "http://127.0.0.1:8790/?chat=a", "mailto:a@b.c", "obsidian://open?vault=V&file=F"] {
            assert!(opens_outside(&u.parse().unwrap()), "{u}");
        }
        for u in ["file:///Applications/Calculator.app", "javascript:alert(1)", "obsidian://advanced-uri?x=1", "smb://host/share"] {
            assert!(!opens_outside(&u.parse().unwrap()), "{u}");
        }
    }
}
