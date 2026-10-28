/** Unique id generation, split out so data/persistence modules can use it without importing the store. */
let uid = 0;
export const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(++uid).toString(36)}`;
