/* Test-only helper, copied into the sideloaded test copy, never part of the extension: writes n bytes of zeros into OPFS piper/<name>. */
onmessage = async (e) => {
  const d = await (await navigator.storage.getDirectory()).getDirectoryHandle("piper", { create: true });
  const h = await d.getFileHandle(e.data.n, { create: true });
  const a = await h.createSyncAccessHandle(); a.truncate(0);
  const b = new Uint8Array(1048576); let w = 0;
  while (w < e.data.s) { const k = Math.min(b.length, e.data.s - w); a.write(b.subarray(0, k), { at: w }); w += k; }
  a.flush(); a.close(); postMessage(w);
};
