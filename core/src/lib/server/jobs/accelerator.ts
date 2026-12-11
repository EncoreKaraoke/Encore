// A leaf both dispatch and saved workers read, so neither imports the other for it (#5425).

const GPU = new Set(['cuda', 'rocm', 'xpu', 'mps']);
/** A worker whose accelerator is a GPU (A-07's device badge, D-15 B6's routing). */
export const isGpuAccelerator = (a: string | undefined) => a !== undefined && GPU.has(a);
