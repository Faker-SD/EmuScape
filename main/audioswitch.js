'use strict';
// (own build) Game sound on a chosen output (Settings → Sound → Game sound on): while a game runs, Windows' default sound
// output is that device (the TV, the headphones), and the one before comes back after. Windows has no command for it: a
// short PowerShell script uses the same interfaces the Sound settings panel does (IMMDeviceEnumerator to read the
// current one, IPolicyConfig to set it, for every role). The devices come from Windows' list of sound outputs.
const { execFile } = require('child_process');

const CS = `
using System; using System.Runtime.InteropServices;
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int EnumAudioEndpoints(int f, int m, out IntPtr d); int GetDefaultAudioEndpoint(int f, int r, out IMMDevice e); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(); int OpenPropertyStore(); int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDE {}
[Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPolicyConfig { int A(); int B(); int C(); int D(); int E(); int F(); int G(); int H(); int I(); int J(); int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role); }
[ComImport, Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9")] class PCC {}
public class BSAud {
  public static string Get() { IMMDevice d; ((IMMDeviceEnumerator)new MMDE()).GetDefaultAudioEndpoint(0, 1, out d); string id; d.GetId(out id); return id; }
  public static void Set(string id) { var p = (IPolicyConfig)new PCC(); for (int r = 0; r < 3; r++) p.SetDefaultEndpoint(id, r); }
}`;
function ps(body, ms = 15000) {
  const script = `$ErrorActionPreference='Stop'; Add-Type -TypeDefinition @'\n${CS}\n'@; ${body}`;
  return new Promise((res, rej) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { windowsHide: true, timeout: ms }, (e, out, err) => e ? rej(new Error(String(err || e.message).trim().split('\n')[0])) : res(String(out || '').trim())));
}
// the sound outputs plugged in now: [{ id, name }] (id as the Sound panel's: {0.0.0.00000000}.{guid})
async function list() {
  if (process.platform !== 'win32') return [];
  const out = await new Promise(res => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "Get-PnpDevice -Class AudioEndpoint -Status OK | Where-Object { $_.InstanceId -like 'SWD\\MMDEVAPI\\{0.0.0.*' } | ForEach-Object { $_.InstanceId.Substring(14) + '|' + $_.FriendlyName }"], { windowsHide: true, timeout: 15000 }, (e, o) => res(e ? '' : String(o || ''))));
  return out.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => { const i = l.indexOf('|'); return { id: l.slice(0, i).toLowerCase(), name: l.slice(i + 1) }; }).filter(d => /^\{0\.0\.0\.0{8}\}\.\{[0-9a-f-]{36}\}$/i.test(d.id));
}
const current = () => ps('[BSAud]::Get()').then(s => s.toLowerCase());
const set = id => { if (!/^\{0\.0\.0\.0{8}\}\.\{[0-9a-f-]{36}\}$/i.test(id)) return Promise.reject(new Error('not a sound output')); return ps(`[BSAud]::Set('${id}')`); };

let log = () => {}, before = '';
function init(o) { log = o.log || log; }
async function begin(want) {
  before = ''; if (process.platform !== 'win32' || !want) return;
  try { const cur = await current(); if (cur === want.toLowerCase()) return; const devs = await list(); if (!devs.some(d => d.id === want.toLowerCase())) { log('Game sound: the chosen output is not plugged in'); return; }
    await set(want); before = cur; log('Game sound: on the chosen output'); } catch (e) { log('Game sound:', e.message); }
}
async function end() { const b = before; before = ''; if (!b) return; try { await set(b); log('Game sound: back on the usual output'); } catch (e) { log('Game sound:', e.message); } }
module.exports = { init, list, current, begin, end };
