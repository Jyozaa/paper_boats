import type { PAPERS } from "./limits.js";

export type Paper = (typeof PAPERS)[number];
export type BoatMeta = { id: string; paper: Paper; created: number };
export type Letter = BoatMeta & {
  body: string;
  notes?: string[];
  sample?: boolean;
};
export type Submission = { body: string; paper: Paper; nonce: string };
export type SubmissionStatus = "pending" | "approved" | "rejected";
export type OwnedLetter = Letter & { status: SubmissionStatus };
export type ValidatedCopies = { letters: Letter[] };
