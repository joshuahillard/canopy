import { cliConnector } from "../cli.mjs";

export default cliConnector({
  id: "codex", name: "Codex", icon: "terminal", bin: "codex",
  signIn: ["login"], signOut: ["logout"], statusArgs: ["login", "status"],
  parse: (r) => r.code === 0
    ? { signedIn: true, detail: (r.stdout + r.stderr).trim().split(/\r?\n/)[0] || "Signed in" }
    : { signedIn: false, detail: "Not signed in" },
});
