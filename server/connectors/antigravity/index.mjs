import { cliConnector } from "../cli.mjs";

export default cliConnector({
  id: "antigravity", name: "Antigravity", icon: "terminal", bin: "agy",
  signIn: ["login"], signOut: ["logout"], statusArgs: ["login", "--status"],
  parse: (r) => {
    const line = (r.stdout + r.stderr).split(/\r?\n/).find((l) => /^Signed in as /i.test(l.trim()));
    return r.code === 0 && line ? { signedIn: true, detail: line.trim() } : { signedIn: false, detail: "Not signed in" };
  },
});
