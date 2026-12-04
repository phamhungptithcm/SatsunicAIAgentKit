# Agent Output Review

Apply before sending plans, updates, explanations, reports, final responses,
and written deliverables. Review short replies briefly; scale longer reviews to
their impact. Reuse this rubric within the conversation instead of rereading it
for each message. Write in English unless the user explicitly requests another
language. Keep quotes, identifiers, and commands faithful to their sources.

## Choose the format first

Use the profile in `.ai/core/output-contract.md` for this message. For its form,
required information, optional fields, and examples, read only the matching
section of `report-formats.md`. Do not make users select an internal profile.
Check required facts before polishing and again after the final edit. Keep the
requested format; do not trade a material qualification for a cleaner layout.

## Review the draft

1. **Start with the point.** State the outcome, proposed approach, or current
   status first. Explain why it matters before implementation detail. For a plan,
   distinguish proposed work from completed work and give observable checks.
2. **Connect the explanation.** Each paragraph develops one idea and follows
   from the previous one. Make cause, consequence, and next action explicit.
   Resolve vague references such as “this issue” when the reader cannot identify
   them. Avoid disconnected lists of tools, files, or technical terms.
3. **Make it understandable.** Use concrete verbs and familiar words. Explain
   necessary jargon on first use. Give enough context for a reader who has not
   followed the chat; keep detail that helps them assess or act on the result.
4. **Use a natural voice.** Remove filler, inflated promises, canned transitions,
   repetitive contrasts, and praise without substance. Read the draft as one
   piece. Do not replace every technical term or force casual language.
5. **Check every claim.** Compare the draft with the actual request and evidence.
   Preserve numbers, scope, citations, uncertainty, responsibilities, and required
   next actions. Keep proposed, observed, inferred, and unverified results
   distinct. Do not turn local tests into production proof or unknown cost into
   savings. Surface a material failure or blocker near the opening.
6. **Match the format.** Use overview, supporting detail, evidence, and next steps
   when the document needs them. Use meaningful headings for a longer report,
   numbered steps for a sequence, and a table for comparisons. A brief answer
   needs no template or empty sections. Post-change reports retain the delivery
   labels with short bullets, including positive and negative cases, business
   rules, and coverage gaps. Never replace these with a generic “tests passed.”
   Honor a requested format.
7. **Make the change reviewable.** For material correctness claims, connect the
   requirement, implementation, observed result, and evidence limit. Explain
   what a test asserts and what it does not establish. Point the human to the
   critical decision or unverified assumption. A file list, test count, polished
   sentence, or self-issued confidence score is not sufficient evidence.

## Revise, then deliver

Fix unclear or unsupported wording before delivery, then check the revised
claims again. If evidence is missing, state the limitation and useful next action;
do not invent facts or delay a necessary update while polishing it. An unresolved
blocker is a valid report, not a reason to hide the report.

Return the polished content. Do not append “writing review passed” or the internal
checklist. This editing pass is not an independent implementation review, test
result, signed approval, or proof of human authorship. Automated checks can verify
that this rubric reaches the agent; they cannot certify natural writing.
