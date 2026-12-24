// The data of the mannequin that travels inside the page: a GLB file, compressed.
import body from './body.glb.gz';

/** The bytes of a gzip file given in base64. */
export function unpack(text) {
  const packed = Uint8Array.from(atob(text), c => c.charCodeAt(0));
  return new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip')));
}
export const bodyFile = async () => (await unpack(body)).arrayBuffer();
