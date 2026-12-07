"use server";

import { getViewer } from "@/lib/viewer";
import { answerDetail, type AnswerDetail } from "@/lib/answer-detail";

// The answer viewer's one server function. A server function rather than an API route
// because client logins may open their own tab pages but never an API route
// (src/proxy.ts); answerDetail checks who's asking next to the data.
export async function loadAnswer(id: string): Promise<AnswerDetail | { error: string }> {
  return answerDetail(id, await getViewer());
}
