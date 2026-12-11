const stamp = () => new Date().toISOString().slice(11, 19);
export const log = (...a) => console.log(`[${stamp()}]`, ...a);
export const warn = (...a) => console.warn(`[${stamp()}] !`, ...a);
export const err = (...a) => console.error(`[${stamp()}] ✗`, ...a);
