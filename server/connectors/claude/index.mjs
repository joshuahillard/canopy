import { cliConnector } from "../cli.mjs";

export default cliConnector({
  id: "claude", name: "Claude", icon: "sparkles", bin: "claude",
  signIn: ["auth", "login"], signOut: ["auth", "logout"], statusArgs: ["auth", "status"],
  parse(r) {
    try {
      const j = JSON.parse(r.stdout);
      return { signedIn: !!j.loggedIn, detail: j.loggedIn ? `Signed in with ${j.authMethod ?? "account"}` : "Not signed in" };
    } catch { return { signedIn: false, detail: "Sign-in state unknown" }; }
  },
});
