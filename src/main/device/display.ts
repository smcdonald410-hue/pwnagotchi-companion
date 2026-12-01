export function validatePng(base64: string): Buffer {
  if (base64.length > 3_000_000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) throw new Error('Invalid display image')
  const data = Buffer.from(base64, 'base64')
  if (data.length < 24 || data.length > 2_000_000 ||
      !data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
      data.toString('ascii', 12, 16) !== 'IHDR' ||
      data.readUInt32BE(16) < 1 || data.readUInt32BE(16) > 4096 ||
      data.readUInt32BE(20) < 1 || data.readUInt32BE(20) > 4096) throw new Error('Invalid or oversized display PNG')
  return data
}
