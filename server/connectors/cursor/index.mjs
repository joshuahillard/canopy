import { cliConnector } from "../cli.mjs";

export default cliConnector({
  id: "cursor", name: "Cursor", icon: "mouse-pointer-2", bin: "cursor",
  signIn: ["login"], signOut: ["logout"], statusArgs: ["status"],
  parse(r) {
    const text = r.stdout.replace(/[^\x20-\x7e\r\n]/g, "").trim();
    if (r.code !== 0 || /not (logged|signed)/i.test(text)) return { signedIn: false, detail: "Not signed in" };
    return /(logged|signed) in/i.test(text)
      ? { signedIn: true, detail: text.split(/\r?\n/)[0] }
      : { signedIn: false, detail: "Sign-in state unknown" };
  },
});
