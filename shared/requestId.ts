/** Letters of an id that tell a request from all others */
const SHORT = 8;

/** The end of an id, which costs a model fewer tokens. The beginning can name the SDK */
export const shortId = (id: string) => id.slice(-SHORT);

/** Whether an id is meant, which can be a short one */
export const isMeant = (id: string, given: string) => id === given || (given.length >= SHORT && id.endsWith(given));
