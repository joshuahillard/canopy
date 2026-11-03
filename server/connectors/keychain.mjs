// OS keychain access. Secrets go to stdin where the OS tool allows it and are never logged or written to files.
import { platform as realPlatform } from "../platform.mjs";
import { runCommand } from "./cli.mjs";

const WIN_TYPES = `
using System; using System.Runtime.InteropServices; using System.Text;
public class CanopyCred {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct CRED { public int Flags; public int Type; public string TargetName; public string Comment; public long LastWritten; public int BlobSize; public IntPtr Blob; public int Persist; public int AttrCount; public IntPtr Attrs; public string Alias; public string User; }
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CredRead(string t, int type, int f, out IntPtr p);
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CredWrite(ref CRED c, int f);
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CredDelete(string t, int type, int f);
  [DllImport("advapi32.dll")] static extern void CredFree(IntPtr p);
  public static int Get(string t) {
    IntPtr p; if (!CredRead(t, 1, 0, out p)) return 2;
    CRED c = (CRED)Marshal.PtrToStructure(p, typeof(CRED));
    byte[] b = new byte[c.BlobSize]; Marshal.Copy(c.Blob, b, 0, c.BlobSize); CredFree(p);
    Console.Out.Write(Encoding.UTF8.GetString(b)); return 0;
  }
  public static int Set(string t, string user, string secret) {
    byte[] b = Encoding.UTF8.GetBytes(secret);
    CRED c = new CRED(); c.Type = 1; c.TargetName = t; c.User = user; c.Persist = 2; c.BlobSize = b.Length;
    c.Blob = Marshal.AllocHGlobal(b.Length); Marshal.Copy(b, 0, c.Blob, b.Length);
    bool ok = CredWrite(ref c, 0); Marshal.FreeHGlobal(c.Blob); return ok ? 0 : 1;
  }
  public static int Del(string t) { return CredDelete(t, 1, 0) ? 0 : 2; }
}`;

const WIN_SCRIPT = (op, target, user) => `
$ErrorActionPreference = "Stop"
Add-Type -TypeDefinition @"
${WIN_TYPES}
"@
$t = '${target.replace(/'/g, "''")}'
$u = '${user.replace(/'/g, "''")}'
switch ('${op}') {
  'get' { exit [CanopyCred]::Get($t) }
  'set' { $s = [Console]::In.ReadToEnd(); exit [CanopyCred]::Set($t, $u, $s) }
  'del' { exit [CanopyCred]::Del($t) }
}`;

const encode = (s) => Buffer.from(s, "utf16le").toString("base64");

const q = (v) => `"${String(v).replace(/[\\"]/g, "\\$&")}"`;

export function createKeychain({ platform = realPlatform, run = runCommand } = {}) {
  const win = (op, service, account, stdin) => {
    const script = WIN_SCRIPT(op, `${service}/${account}`, account);
    return run("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encode(script)], { stdin, timeout: 20_000 });
  };

  async function get(service, account) {
    let r;
    if (platform.win) r = await win("get", service, account);
    else if (platform.mac) r = await run("security", ["find-generic-password", "-s", service, "-a", account, "-w"]);
    else r = await run("secret-tool", ["lookup", "service", service, "account", account]);
    if (r.code !== 0) return null;
    return platform.mac ? r.stdout.replace(/\r?\n$/, "") : r.stdout;
  }

  async function set(service, account, secret) {
    // A line break would end the `security -i` command and start another.
    if (/[\0-\x1f\x7f]/.test(`${service}${account}${secret}`)) throw new Error("A secret cannot contain line breaks or control characters");
    let r;
    if (platform.win) r = await win("set", service, account, secret);
    // `security` has no stdin option for the password; this is the one place it is briefly on a command line.
    // security -i reads the command from stdin, so the secret never appears in the process list.
    else if (platform.mac) r = await run("security", ["-i"], { stdin: `add-generic-password -U -s ${q(service)} -a ${q(account)} -w ${q(secret)}
` });
    else r = await run("secret-tool", ["store", "--label", `${service} ${account}`, "service", service, "account", account], { stdin: secret });
    if (r.code !== 0) throw new Error("Could not save to the OS keychain");
  }

  async function remove(service, account) {
    let r;
    if (platform.win) r = await win("del", service, account);
    else if (platform.mac) r = await run("security", ["delete-generic-password", "-s", service, "-a", account]);
    else r = await run("secret-tool", ["clear", "service", service, "account", account]);
    return r.code === 0;
  }

  return { get, set, remove };
}

export const keychain = createKeychain();
