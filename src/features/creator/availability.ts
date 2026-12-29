// The reader ships independently. Later Creator and AI entry points opt in separately.
export const readerEnabled = import.meta.env.VITE_CREATOR_READER !== "0";
export const creatorEnabled = import.meta.env.VITE_DOCUMENT_CREATOR === "1";
export const profileEnabled = readerEnabled || creatorEnabled;
export const creatorAiEnabled = import.meta.env.VITE_CREATOR_AI === "1";
