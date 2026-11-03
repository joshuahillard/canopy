import { cliConnector } from "../cli.mjs";

// grok has login and logout but no status command.
export default cliConnector({
  id: "grok", name: "Grok", icon: "zap", bin: "grok",
  signIn: ["login", "--oauth"], signOut: ["logout"], statusArgs: null,
});
