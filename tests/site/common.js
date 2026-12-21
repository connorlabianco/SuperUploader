window.log = []; window.blobs = [];
function record(label, files){ for (const f of files) { window.log.push({label, name: f.name, size: f.size, type: f.type, t: performance.now()}); window.blobs.push(f); } }
window.fileB64 = async (i) => { const b = new Uint8Array(await window.blobs[i].arrayBuffer()); let s=''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
