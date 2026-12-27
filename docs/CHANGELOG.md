## 1.0.65 (2026-12-26) - Why it stopped stays on screen

- Reader: when a voice failed, the reason was written to the status line and then painted over a moment later by routine text - a recognition line, or "Loaded ... Press Play" once a document finished loading. For that moment the reader showed "Press Play" instead of the reason it had stopped. A speech error now outlasts recognition lines, appended pages and routine status, and it is cleared by the user acting on it: Play, Stop, or opening another document. Progress, recognition and file status keep updating underneath; they just no longer paint over the reason.
- Tests: with a Piper failure injected at speechSynthesis on the built package, the notice stays on the status line through a failed retry and until a new document is opened, where the ordinary file status takes over; Stop stays disabled throughout and the reader never restarts into the failure by itself. Two limits: the failure is injected at speechSynthesis, so this proves the reader's response rather than Piper's ability to fail, and the notice surviving a page arriving mid-scan is code-read rather than driven, because the test machine kills a tab that holds a voice and the OCR worker at the same time - the recognition line now goes through the same guard.

## 1.0.64 (2026-12-26) - A voice failure says what went wrong

- Reader: when a Piper voice failed, the reader's own error handler threw before it could report the cause, because it referred to two variables that were never declared anywhere in the file. What the user saw was the handler's own exception, "mySeq is not defined", instead of the message that says what is wrong with the voice and what to do about it. Both variables are now declared, one per utterance, and the handler reports the real message. Nothing about how anything sounds changes.
- Tests: a new unit test makes a Piper voice failure fire and asserts that the message reaches the error report. It fails on 1.0.63, where the handler throws and the message never arrives (1 of 13 in the engine test file), and it passes on this build, where the suite is 179 of 179.

## 1.0.63 (2026-12-26) - A long sentence breaks at a comma when one is in reach

- Reader: a sentence longer than the 260-character cap is spoken in pieces, and the cut inside it used to fall wherever the last space before the cap happened to be. 1.0.62 stopped that space from stranding a determiner, a preposition or an auxiliary; this release puts the break at a clause mark when the sentence has one, a comma, semicolon, colon or spaced dash at or after the 150-character floor. The last piece of the chunk then ends on punctuation, which the voice reads with continuation intonation instead of a fall.
- Reader: the two chunk texts, before and after. "These are my enticements, and they are sufficient to conquer all fear of danger or death and to induce me to commence this laborious voyage with the joy a child feels when he embarks in a little boat, with his holiday mates, on an expedition of discovery up" / "his native river." becomes "...with his holiday mates," / "up his native river." The break moves from a word in the middle of a phrase to the comma before it.
- Tests: on four books, of the boundaries inside sentences longer than the cap, those ending on a clause mark rose from 18 to 109 and those ending on a bare word fell from 148 to 65; the ones ending on a determiner, preposition or auxiliary fell from 4 to 2. The pause at the break did not change: 120 to 220 ms before and 130 to 260 ms after, median 150 ms in both, measured on a matched two-sentence recording made with the local voice before and after, which also carries a sentence whose cut does not move as a control. The comparison supports a different cut placement and no change in pause length; it says nothing about throughput or reading speed.
- Cost, plainly: 959 chunks become 981 on those four books, 22 more text chunks, 2.3%, and the mean chunk falls from 201.3 to 196.8 characters. The cut rule's floor and cap are unchanged, and the sentence lists are identical, as they must be for a chunking change. A chunk can still end shorter than the floor when it carries the tail of a sentence; that was true before this release too.

## 1.0.62 (2026-12-25) - A long sentence no longer stops in the middle of a phrase

- Reader: a sentence longer than the chunk cap is cut at a space, and the cut used to fall wherever the last space before the cap happened to be. When that space left a determiner, a preposition or an auxiliary at the end of a chunk, the voice stopped between a word and what it belongs to: "so many months are" then "requisite", or "of Leviathan, by many" then "nations and generations". The cut now steps back over such a word, or forward past it when stepping back would leave too short a chunk, so the stop lands at the edge of a phrase instead.
- Reader: the two cases that prompted it, as they are spoken before and after. Frankenstein: "...so many months are" / "requisite; or by ascertaining the secret of the magnet..." becomes "...so many months" / "are requisite; or by ascertaining the secret of the magnet...". Moby-Dick: "...sung of Leviathan, by many" / "nations and generations, including our own." becomes "...sung of Leviathan," / "by many nations and generations, including our own."
- Tests: on four books, the interior cuts - the cuts inside sentences longer than the cap, which are the only mid-sentence cuts this reader makes - that ended on a determiner, preposition or auxiliary fell from 56 of 121 (46.3%) to 2 of 121 (1.7%): determiners 32 to 0, auxiliaries 10 to 0, prepositions 14 to 2. Per book, stranded over interior: Pride and Prejudice 23/42 to 1/42, Frankenstein 18/36 to 0/36, Sherlock Holmes 4/12 to 0/12, Moby-Dick 11/31 to 1/31. In sentences, that is about one sentence in forty becoming about one in a thousand, and only among sentences longer than 260 characters, which is 5% of sentences in those books.
- Tests: the sentence lists are untouched, as they must be for a chunking change - the four documents at 302, 354, 1,049 and 104 sentences and the 194-page RFC at 3,027, identical to 1.0.61. Two paragraphs recorded with the local voice, before and after, came out 42.6 s and 42.2 s with the same two sentences and no page errors; neither recording contains a silence of a quarter second or more, so what changed is which word the voice stops after, not the length of any pause.
- Limit: the worst case is the old chunking. A cut moves at most 24 characters, a chunk never falls below 150 characters, and the cap stays at 260, so no chunk grows past it and none becomes short enough to sound clipped. Two cuts still land on a preposition ("after his", "before him") where the budget or the floor left no better place to put them. Only the hard split of an over-long sentence is affected; sentences under the cap are chunked exactly as before.

## 1.0.61 (2026-12-24) - A sentence continued across a page edge is joined, and a rewritten list waits for a pause

- Reader: when the text recognised so far splits into sentences that differ from what the reader has already been given, the new list is held and swapped in at the next pause or idle instead of being appended. Two things come from that: text which does not extend what was split no longer duplicates, and a sentence continued across a page edge - "We spoke with Dr." then "Smith before lunch." - is joined instead of being read as two.
- Reader: the swap never happens while a voice is speaking. The playhead is carried by matching the sentence text and preferring the same index, because a document can repeat a sentence word for word and the first textual match would take the reader backwards. On the sentence that gets joined it stays on that sentence as it grows, on a sentence after the join it stays on the same text even when the index shifts, and a repeated sentence keeps the occurrence the reader was on.
- Tests: four probe cases on the built package. A single-newline seam joins the abbreviation while the reader is idle; the same text while speaking holds the replacement until the pause and then applies it; a plain extension still appends; and a text that is not an extension replaces the list once, with no duplication. Three playhead cases: index 1 stays on its sentence as it grows, index 2 stays on the same text with the count unchanged, and a join that reduces the count moves the playhead from index 3 to index 2 on the same words, with the numbering following it.
- Tests: what reaches the voice after a swap, on the built package. A drained reader with playback intent on starts at the current sentence once - "C three. joined." - with no repeated prefix. A document whose sentence text repeats keeps the occurrence the reader was on: the same-index rule lands on index 2 where the first-match rule landed on index 1, measured on the two builds side by side. A paused reader gets the new list with no play call at all. A speaking reader gets no swap until the pause.
- Tests: unchanged against 1.0.60 on the same fixtures - the boundary series 215, 146, 105, 465 with the same ten sentences, the one-sentence page at 4 sentences, 4 audio starts and 3 splitter calls carrying 227 characters, and the unit suite at 178/178.
- Tests: on the harness that can hold a scan, against 1.0.60 as the control. A first page carrying one line with no full stop shows that line, enables Play and carries on into the next page with one press. The drain fixture resumes at "Sentence 3 of 109" with the highlight on the first new sentence and no repeat. A five-page true OCR scan with four appends after playback started grew the numbering only, kept the spoken sentence's index and its text, kept the highlight on the voice, and ran to 15 of 15 with no page errors.
- Scope: the playhead mapping is defensive. On the OCR pipeline a replacement does not fire in practice - pages are joined by a blank line, which the splitter treats as a paragraph break, so nothing the recogniser emits rewrites a sentence it has already given the reader - and the mapping exists for the seams where a rewrite can happen. Two scan runs and a direct splitter test agree on that.
- Limit: on an ordinary scan the swap does not fire at all. A blank-line seam is a paragraph break in the splitter, so a page boundary cannot rewrite a sentence that was already emitted - measured on the five-page scan above, where no replacement was applied. It exists for the single-newline seam and for the fallback where the text does not extend what was split. When it does fire, a join reduces the sentence count, so the numbering under the text changes at that moment ("Sentence 4 of 4" becomes "Sentence 3 of 3") and the list is re-rendered once, at a pause; the playhead itself stays on the same words in every case measured. The abbreviation case is proven by probe rather than end to end, because an image page whose recognised text ends without a newline could not be built here. The 1.0.60 saving still applies only where the seam between pages is a blank line.

## 1.0.60 (2026-12-23) - A scan is split whole far less often while it is being recognised

- Reader: while a scan is being recognised, the splitter is handed only the text that is new, when the seam between two pages is a blank line - the one place the splitter is guaranteed to break a sentence whatever follows it. On the boundary fixture the calls went 215, 215, 361, 466, 465 (1,722 characters) to 215, 146, 105, 465 (931 characters), with the sentence list unchanged. Where a document's pages are joined by a single newline the whole text is still split, as before, so this is not a claim about every scan: it is about the seams it covers.
- Reader: one split per hand-over. The reader recorded what it had split only after starting the new sentences, and starting them fired a progress event that came straight back into the same function and split the same text a second time. It records first now, which removed a whole duplicate split - the repeated 215 in the series above - rather than shaving it.
- Tests: the boundary series and sentence list above, on the built package against 1.0.59 in the same session. A scanned page carrying one sentence keeps Play working: 4 sentences, 4 audio starts, 3 splitter calls carrying 227 characters, against 5 calls and 387 characters on 1.0.59. A first page carrying one line with no full stop still shows that line, enables Play, starts speaking while the queue holds only that line, and carries on into the next page with one press; the same four checks hold on 1.0.59. Unit suite 178/178.
- Tests: a text PDF never enters this path. The 194-page RFC recorded no progressive split at all and the same 3,027 sentences as 1.0.59, so this release is about scanned documents only.
- Tests: an abbreviation at a page edge is not made worse and not fixed here. A scanned page ending "We spoke with Dr." followed by a page starting "Smith before lunch. Next topic." produces "We spoke with Dr." and "Smith before lunch." as separate sentences, where the whole text gives "We spoke with Dr. Smith before lunch." That is what 1.0.59 already does on the same fixture, list for list, because the progressive reader appends what each page yields and never re-joins it. This release does not cut at a full stop, so it adds no new case of it.
- Limit: the saving needs a blank line at the seam, so a document whose pages are joined by a single newline is split whole, as before. The fallback for text that does not extend what was split is still the old path: it appends what the new split yields and neither checks the prefix nor replaces the list at a pause, so the non-prefix case is open. The boundary between two recognised pages is still protected by the blank line that joins them, as in 1.0.56, not by anything in the code. Joining an abbreviation across a page edge needs the list replaced at a pause, which is the open item.

## 1.0.59 (2026-12-23) - Reading carries on however it was started, and a voice error is not retried on its own

- Reader: playback started with the Space key now carries on when the rest of a scan arrives, as playback started with the Play button already did. Space goes through the same handler as the button, so it also picks up the button's behaviour when a document is read from a marked position.
- Reader: starting playback by clicking a sentence, by pressing Enter or Space on a focused sentence, or from the word menu records the request the same way Play does, so those carry on too instead of stopping at the first drain.
- Reader: an idle reached because the voice failed now ends that request, so a page of text arriving later cannot start playback into the same error. Pressing Play again asks for it afresh, once the voice is fixed.
- Tests: Space to play, the queue drains, the next page arrives: the reader resumed at the first new sentence. Click to play, then a drain: resumed. Space, then Pause on the last sentence before the drain: stayed silent. Space, then Stop at the drained moment: stayed silent. On the shipped 1.0.58 the same Space run stayed silent, so the gap was real and this closes it. At a drained moment the reader offers no Pause control, so pausing during a drain means pausing on the last sentence before it, which is what was run.
- Tests: the retry guard was proven by probe rather than by a real voice failure, because a Piper failure cannot be forced on demand here. Driving the append path with the request set, a speech error set and the engine idle, playback was not started; with no error it was started once; with no request, and with the engine speaking, it was not started. The same probe on the shipped 1.0.58 started playback in the error case, which is the fault this closes.
- Tests: the four documents and the 194-page RFC split into the same sentences as 1.0.58 - 302, 354, 1,049, 104 and 3,027; the one-sentence page still plays, 4 audio starts, ending at "Sentence 4 of 4"; unit suite 178/178.
- Limit: the resume still depends on the blank line between two recognised pages to keep a boundary sentence whole, as in 1.0.56, not on anything in the code. A tab put in the background carries on reading rather than pausing itself, which is the intended behaviour for a reader the user started and did not stop, but it is worth knowing. The retry guard covers playback the reader itself started; a voice failure that leaves the engine in "speaking" rather than idle is outside it.

## 1.0.58 (2026-12-22) - Play works again on a one-sentence page, and reading carries on when the next page arrives

- Reader: the held-back sentence introduced in 1.0.57 is reverted, and the reader behaves as it did in 1.0.56. The guard kept the last sentence of a partly recognised page out of the reading queue until its ending was known, which was safe for the text but left nothing to play when the first recognised page carried a single sentence: the page stayed on "Loading", Play stayed disabled, and nothing happened until a second sentence arrived. A reader that looks stuck is worse than the fault the guard prevented, so the guard comes out until a version that keeps Play working is proven.
- Reader: when the reading queue runs dry while the rest of a scanned document is still being recognised, the reader now carries on by itself as soon as the next page's text arrives. Before this it stopped at the end of what it had, said so, and waited for a second press of Play. It resumes only if the user had started it and has not pressed Stop or Pause since: those two end the intent, and loading a new document clears it. A paused reader stays silent when text arrives, and a reader whose tab was put in the background keeps its intent, so it is audible again when the tab comes back. Stop stays enabled while the reader is waiting for the rest of a scan, so it can be pressed at the drained moment to cancel the resume; it goes back to disabled once nothing is playing and nothing is wanted.
- Tests: the reader keeps the 1.0.56 text path and adds two changes on top, and it splits the same four documents and the same 194-page RFC into the same sentences as 1.0.56, run in the same session and compared sentence by sentence: 302, 354, 1,049 and 104 sentences, and 3,027 for the RFC, all identical. The boundary fixture gives ten sentences with the queue equal to the page in both builds, and 15 audio starts in both. Unit suite 178/178.
- Tests: the resume, on a build with the change, one run per case, no page errors. A queue that drained at "Sentence 2 of 2" with 5 audio starts spoke again on its own when the next page's text arrived 11.7 seconds later, starting at the first new sentence, "Sentence 3 of 109", with no repeat of what had already been read, and ran to the end with 32 starts. Stop during that drain, with two pages arriving afterwards: silence, the start count stayed at 3. Pause during the drain, with a page arriving afterwards: silent, and the reader ended idle rather than staying literally paused. A tab put in the background during the drain resumed and was audible while backgrounded, 31 starts.
- Limit: the boundary between two recognised pages is still protected only by the blank line that joins them, as in 1.0.56, not by anything in the code; holding the sentence back from the queue without disabling Play is still open. Resuming after Pause ends idle rather than literally paused, and a backgrounded tab carries on reading, which is the intended behaviour for a reader the user started and did not stop, but it is worth knowing.

## 1.0.57 (2026-12-22) - A sentence that runs over a page break is spoken once, whole

- Reader: while a scanned document is still being recognised, the sentence at the end of the text recognised so far is held back until the next page arrives, then spoken once and in full as soon as its ending is known. Before this, that sentence reached the reading queue as soon as it appeared and stayed correct only because recognised pages are joined with a blank line, which forces a sentence boundary at the page break; holding it back makes that a property of the code rather than of that blank line. This change was reverted in 1.0.58, see below.
- Tests: a three-page fixture, two image-only pages whose sentence runs from the foot of the first to the head of the second, then a text page, with Play pressed before the second page is recognised. What was handed to the reading queue was recorded directly rather than read off the page. Before the change, with the newline that separates recognised pages removed, the second half of that sentence never reached the queue and never appeared on the page: nine sentences against ten. After the change the sentence is queued once and whole, the page and the queue agree, and playback reaches the last sentence and stops on its own. On the same fixture with the page separator as it ships, ten sentences before and after, queue equal to page, no restart. The four documents keep their exact lists, 302, 354, 1,049 and 104 sentences, and the 194-page file opens in about the same time as before.
- Limit: the fix is proven on one fixture and its variant, on Chromium with a Piper voice. Two things are named here rather than left unsaid: 39 sentences of the 194-page RFC still carry header or footer text, on pages where it is extracted on the same line as body text, and the furniture rule also removes a body line that genuinely repeats at a page edge on half the pages, such as a refrain, a repeated heading or boilerplate. The second is the rule doing what it was built to do, not a defect, but it costs a sentence. The recognition path still splits the whole accumulated text once per page, which is wasteful on a long scan; that is a separate change and is not in this release.

## 1.0.56 (2026-12-21) - Page furniture is no longer read out, and a long document opens in about a second

- Reader: text taken from a PDF no longer includes the running header, the running footer or the page number. Furniture is recognised by where it sits and by how often it comes back, never by being short or by containing digits: the line has to be one of the first two or last two lines of its page, either in the outer 15% of the page or outside the page's main text block, and the same words with the digits normalised have to appear on at least three pages and on half the pages. A page number is recognised by its shape instead (3, - 3 -, Page 3, 3 of 12, iii) and dropped once three pages of the document carry one in a margin. A one-word running head of at least twelve characters at the top of the page ("Introduction") counts as furniture too, and the page number printed on the next line goes with it.
- Reader: a line that is part of a text block is left alone, so a column heading near the top of a two-column page survives, and a number alone in the middle of a page is never treated as a page number, so a formula keeps its numerator. Both were found on real documents: the first version of this rule dropped "1" from a displayed 1/sqrt(dk) on an arXiv paper, and an earlier attempt at stripping the end of the last lines took the tail off real body sentences.
- Tests: unit suite 178/178 on the final tree, eight of the tests new. Real documents downloaded rather than fixtures, on the built package: RFC 9110 HTTP Semantics, all 194 pages of the published file (A4, sha256 60b30efa1048900833d1758440247fe8ac85a3134f2327388dcb24e07d814c89), 3,233 sentences to 3,027 with the sentences carrying header or footer text down from 272 to 39; the same document's twelve body pages alone, 313 to 302; arXiv 1706.03762, fifteen pages, 362 to 354, only the bare page numbers; IRS Publication 17, twelve body pages, 1,055 to 1,049 with none of its footer left; Unicode Standard 15.0 chapter 1, 104 to 104 with its running heads down from six to one and the chapter title still spoken. Opening the 194-page document takes 65.8 seconds against 67.1 seconds before the change, so the pass is inside the noise of a document that size.
- Reader: a long text PDF opens in about a second instead of waiting for the whole document. The reader was handing the text extracted so far to the sentence splitter after every page, so a 194-page document was split 194 times over a growing document; the text is now handed over once, when the extraction of that run ends. The text itself does not change: on the 194-page file the sentence list is identical, sentence for sentence, to the version before this.
- Reader: a document that mixes text pages with scanned pages keeps reading to its last page. The tail after a scanned page now reaches the reading queue, and the queue grows while the voice is still speaking, so playback carries on into those sentences. The text before a scanned page is shown as soon as it is read, without waiting for the scan behind it to be recognised. Before this, the text after a scanned page only arrived once the reader had reached the end of what it already had and stopped, so a mixed document needed Play pressed a second time.
- Tests: a three-page fixture, a text page, a scanned page with no text layer, and a text page again, played on the built package with a Piper voice and Play pressed before the last page's text had arrived. The page grew from 21 to 27 sentences while it was speaking and the run carried on to the last sentence without a second press: 49 audio starts, no restart, every page's text spoken once and in page order, and the final list identical to a fully settled load of the same file. The 1.0.55 build behaves the same way on that fixture; this build, before this change, stopped at sentence 22 of 27 and went idle with the last six sentences unspoken. The all-text 194-page timing is unchanged by the change, 2,408 ms against 2,346 ms, and the four documents keep their exact lists.
- Tests: RFC 9110, 194 pages as the reader sees them, same session: open 2,484 ms against 64,862 ms before, first text on screen 1,481 ms, and 3,027 sentences on both sides with the lists equal. Four other documents keep their exact lists too, 302, 354, 1,049 and 104 sentences. Repo end-to-end suite passes, its long-document case 140 ms against 160 to 219 ms. Firefox ESR plays the twelve-page RFC sample with first audio at 5,646 ms and no page errors. Unit suite 178/178.
- Limit: 39 sentences of the 194-page RFC still carry header or footer text, on pages where the header or footer is extracted on the same line as body text and cannot be separated without looking inside the line. The Unicode chapter keeps one running head on its last page, which is laid out differently from the others. The faster open is also not the fastest one that was built: a variant that showed the first pages while the rest was still being extracted reached first text at 1,151 ms, but its sentence boundaries differed from the whole-document text in 145 places on the 194-page file, so it was left out until it can be made exact. What shipped is the batching fix alone, which changes no text.

## 1.0.55 (2026-12-20) - A scan can be read while it is recognised, and a slow first byte is not a stall

- Reader: a scanned PDF now shows its text page by page instead of all at once when every page has been recognised. Play works from the first pages, and the rest arrives while they are being read: new sentences are added to the end of the page and to the end of the reading queue, so playback carries on into them instead of stopping or starting again. Before, a scan showed nothing at all until the whole document had been recognised, which on a long document is the whole wait.
- Reader: the progress line names the page being recognised, so the text on screen is not taken for the whole document. When reading began before recognition finished, the status line says how many sentences are there so far.
- Tests: unit suite 170/170 on the final tree. Built package, headless Chromium, an 8-page scanned fixture, one harness and one session for both builds: first text at 2,481 ms with 7 sentences, against 10,788 ms with all 60 on 1.0.54, about 4.3 times sooner. With a Piper voice selected and Play pressed as soon as the first text appeared: first audio at 8,689 ms while the progress line still said "Recognising text on page 4 of 8"; the page grew from 7 to 60 sentences while it was speaking; audio starts continued after recognition finished, 3 at 19,581 ms when the line changed to "Loaded ... 60 sentences", 4 at 21,598 ms and 8 at 29,669 ms, and the line advanced to "Sentence 4 of 60 - speaking" without restarting.
- Voice download: the wait for a first byte is no longer counted as a stalled transfer. A download now runs three windows instead of one: 120 seconds to get a connection and its first byte (DNS, TLS, a redirect and a slow server's think time all happen there), 30 seconds with no data once bytes are moving, and 120 seconds while a downloaded file is being checked. Before, the same 30 seconds covered the wait for the first byte, so a slow but perfectly good connection could be aborted before anything arrived. The message names the phase it was actually in: "the connection did not answer for 120 seconds" for a connection that never answers, "the connection stalled: no data for 30 seconds" for a transfer that stops, and "checking the downloaded file did not finish within 120 seconds" for a checksum that does not finish. Before, a checksum that did not finish was reported as no data arriving, which blamed the connection for something that is not the connection.
- Voice download: the small .onnx.json now reports the checking phase as well, so its checksum runs under the same 120 second window as the model's instead of being counted as network time.
- Tests: unit suite 170/170 on the final tree. First byte, paired in one session against a local server standing in for the voice host, with the model's headers held back 35 seconds and then served normally: the shipped 1.0.54 package aborted at 30,625 ms with "the connection stalled and no data arrived for 30 seconds", nothing stored; this build stored both files at exactly their pinned sizes, 63,221,984 and 6,295 bytes, with no error. Message by phase, on the built package, driving the real download state machine with a worker that reports a phase and then goes silent, with its timers scaled 1:100 so one run can observe all three: a connection that never answers rejects with "the connection did not answer for 120 seconds", a transfer that stops after bytes moved with "the connection stalled: no data for 30 seconds", and a checksum that does not finish with "checking the downloaded file did not finish within 120 seconds". The real 120 and 30 second durations are the constants in the code and were not timed end to end; what the scaled run proves is which message each phase produces.
- Limit: the first-text figures are a paired comparison against the shipped 1.0.54 package, measured in the same session because absolute timings move with machine load. The audio-during-recognition figures are measured on the new build only: the 1.0.54 side of that run did not produce a playback measurement, so nothing here claims a paired comparison for playback. One 8-page fixture, one machine, headless Chromium, no physical phone check.

## 1.0.54 (2026-12-20) - A voice download that stops receiving data gives up instead of hanging

- Reader: a voice download from the voice list now gives up after 30 seconds with no data. It stops the download, removes anything it had written, says the connection stalled and leaves the download arrow there for a retry. Before, a connection that stopped mid-file froze the progress ring at whatever percentage it had reached, with Cancel as the only way out and no way to tell whether waiting would help. A download that is slow but still receiving data is not affected: every progress report restarts the 30 second count. Checking a file that has arrived gets its own longer window, because no network traffic is expected then. The reader's own Download now button already behaved this way and is unchanged.
- Tests: unit suite 170/170 on the final tree. Against a local server standing in for the voice host: a request that sends headers and 300 KB and then nothing aborted at 30,664 ms with the message above, left no files in browser storage and put all four download arrows back; a request trickled slowly showed progress climbing 0 to 6 percent over 80 seconds with no abort; a normal request stored both files at exactly their pinned sizes, 63,221,984 and 6,295 bytes. A real download from huggingface.co on the built package, with no proxy: both files stored at the same sizes, their sha256 matching the pinned values, the voice selected and speaking.
- Limit: the stall cases used a local server in place of huggingface.co; the real download was one voice on one connection, Chromium only. The 30 second figure was measured, not tuned.

## 1.0.53 (2026-12-16) - Long sentences are cut into shorter pieces at legal boundaries

- Reader: the reader now cuts text into pieces of at most 45 characters before synthesis. A cut never ends a piece on a determiner, preposition, auxiliary, title or possessive: inside the window the splitter prefers a punctuation boundary, then a conjunction or subordinator, then the last space that leaves a legal ending. The previous rule, which started splitting only above 75 characters and only cut pieces longer than 60, is gone.
- Tests: unit suite 170/170 on the final tree. Playback measured on the built package in Firefox ESR with a null audio sink, on two fixtures, four alternating runs per arm. On a document with one very long sentence the worst pause falls from about 2.8 s to about 1.7 s and total silence by about a quarter, 3,954 ms to 3,037 ms. On ordinary prose the pauses are unchanged: mean worst stop 1,207 ms before and 1,281 ms after, mean total silence 3,748 ms and 3,802 ms, inside the run-to-run spread. Cuts that end a piece on a function word go from 2 to 0 on the prose and from 6 to 0 on the document, and the longest piece goes from 78 to 44 characters. The reader makes more pieces, 32 to 45 on the prose and 30 to 34 on the document, every one of them at a legal boundary.
- Limit: one four-core machine, headless Firefox, audio counted by tapping the source node rather than heard. Absolute timings move with machine load, so the figures above come from alternating runs of the same build.

## 1.0.52 (2026-12-15) - The voice engine's thread count asks for what the page actually has

- Reader: the Piper worker no longer decides the engine's thread count from cross-origin isolation. It asks for one thread when the page has no SharedArrayBuffer and for up to four, capped by cores, when it has one: `typeof SharedArrayBuffer === "undefined" ? 1 : Math.min(4, (navigator.hardwareConcurrency || 2))`. Firefox gives an extension page no cross-origin isolation, so there is no SharedArrayBuffer and the engine runs one thread there whatever the line asks for. Chrome does give an extension page both: measured on the reader page in Chrome for Testing 159, crossOriginIsolated is true and typeof SharedArrayBuffer is "function", so Chrome asks for up to four threads, capped by cores, exactly as it did before. The setting now names the thing the thread count actually gates on. The old line tested cross-origin isolation, and the comment beside it said an extension page is not cross-origin isolated in Firefox or in Chrome and that neither browser gives it shared memory; that was wrong about Chrome, and both the line and its comment are gone from the source file. The same rule is set the same way in the bundle source the package is built from (third-party/SOURCE/piper-bundle-build/v2/went.js), and each file's comment names the other, so a rebuild cannot drift from the shipped file.
- Tests: unit suite 170/170. Firefox ESR 153.9.0 on a four-core cloud runner, built package, one 20-sentence document played from start to finish, run twice on the same build: 20 of 20 sentences started and 20 ended in both runs, finishing on "Sentence 20 of 20 - idle" with no errors. First audio 2,081 ms and 3,147 ms; total silence between sentences 3,829 ms and 6,029 ms; longest single pause 3,169 ms and 4,708 ms. In both runs the long gap is the first one, between sentence 1 and sentence 2 while the voice is still loading ahead, and every gap after it is under 130 ms. The spread between the two runs is runner load on the same machine, not a code difference. Stop while the next sentence was still being synthesised (progress at "Sentence 5 of 20 - speaking"): 0 new starts and 0 audio after Stop, the one worker was terminated with none left alive, no rejected jobs, and Play afterwards started again from sentence 2 with audio. The Chrome figure in the entry above is a capability measurement on the reader page in Chrome for Testing 159, not a playback run.
- Limit: one four-core cloud runner, one document, headless Firefox with a null audio sink; audio is counted by tapping the source node, not heard. The end-to-end run's wall clock was not recorded correctly (that mode mixed two clocks), so no wall time is quoted. Absolute timings move with runner load: the two figures above are the same build measured twice. Chrome was used for the capability measurement only.

## 1.0.51 (2026-12-12) - A paused hidden tab gives its voice model back

- Reader: a tab that is paused and hidden for more than 300 seconds now releases the Piper voice model instead of holding it. That returns the memory a resident model takes (roughly 200 to 400 MB) and costs about 2.4 seconds when you come back and press Play, because the sentence restarts from its beginning on a fresh worker. A tab that is playing, or paused and still visible, keeps its model exactly as before: only a tab that is paused and stays hidden past 300 seconds is affected.
- Reader: the release is a clean stop. The paused sentence is stopped and cleared the same way Stop does it, so Play after a release restarts the sentence instead of doing nothing, and no half-open audio source is left behind.
- Reader: a context promise rejected by a release no longer surfaces as an unhandled "AudioContext is closed" error.

- Tests: unit suite 170/170. Firefox ESR, one core, drop window shortened to 2 s for the drill: paused and hidden past the window, the worker was terminated (created 1, terminated 1), and Play after returning produced audio at 2,363 / 2,399 / 2,469 ms across three cycles, flat, with exactly one worker alive at each point and the reader advancing to the next sentence. Pausing at 120, 250 and 400 ms after Play all resumed with audio and no error. A second, independent harness on the same file passed the decode-instant, rapid pause/resume and synthesis-in-flight cases with zero unhandled rejections across eight cycles.
- Limit: the drills ran with the drop window at 2 seconds; the shipping 300-second window itself was not timed end to end. One core, Firefox only, no physical phone check.

## 1.0.50 (2026-12-11) - Piper voice preloaded, download failures say why

- Reader: the selected Piper voice starts downloading as soon as a reader page opens, in every open reader tab, instead of only when Play is pressed. The note under the player shows the progress; Play starts as soon as the file is there and verified.
- Reader: when a voice download fails, the note now names the real cause - the HTTP status, an incomplete transfer, or a checksum mismatch - and the status line keeps that cause ("Piper stopped: ... Pick a voice to continue.") until another voice is picked. Before, the note showed a generic failure and the status line could be overwritten by an unrelated error.
- Voice source: the alternate copy of the LJSpeech voice is pinned to the commit that added it instead of to the branch name, so the URL keeps serving the same file.

- Tests: unit suite 170/170 on the final tree. Download test on the built package with an empty voice store (Firefox ESR): the pinned alternate URL served 38,911,108 bytes, sha256 53dd5f3e, first audio 2,460 ms; with that source made unavailable, the Hugging Face copy served 114,199,011 bytes, sha256 5d4f08ba, first audio 3,347 ms, audio confirmed in the page rather than only a successful response. Failure drill with a truncated model served under its full length: the note said the checksum did not match, nothing was stored, no audio was produced, and the reader stayed usable.
- Limit: the failure drill used a local server in place of Hugging Face; a real network drop mid-download was not tested. No physical phone check.

## 1.0.28 (2026-11-26) - Firefox local-file message

- Fix: in Firefox, the popup on a local file:// tab no longer suggests the Chromium "Allow access to file URLs" setting. It says: "This page can't read local files in Firefox. Open the file in the PDF / text reader above instead." Chromium and Brave keep the file-access message. Both now point to the reader button above the message (it said "below").
- Tests: firefox-msgflow with MSGFLOW_FILE opens a real file:// tab through WebDriver and clicks the real popup button; PASS on Firefox 153.8 ESR and 140.8 ESR.
- Test environment correction: test/firefox-msgflow.js used the system Firefox ESR 140.8 until this version; it now defaults to the 153.8 ESR binary (like the other Firefox tests). Earlier CHANGELOG lines that say the message-flow suite passed on "ESR 153.8" refer to runs whose binary was not recorded and may have been 140.8. Real versions: ~/browsers firefox-esr 153.8.0esr, system firefox-esr 140.8.0esr.
- Limit: local file tabs in Firefox remain unsupported (the extension cannot inject into them on 153.8).

## 1.0.27 (2026-11-26) - Closed details are not read

- Text inside a closed expandable section (the HTML details element) is no longer read: only its summary line is read until the section is opened. This applies to web pages and to uploaded HTML files. An open section is read in full. Text scrolled out of view is still read. User-approved ("reading only what is shown").
- Tests: new test/details-upload-e2e.js, adversarial extract cases for closed, nested and open details (Chromium and Firefox).

## 1.0.26 (2026-11-26) - Collapsible player

- The whole player box can be collapsed with an arrow at the end of the transport row (up when expanded, down when collapsed). Collapsed shows only Back, Play, Pause, Forward and the arrow. Playback and Settings state are kept. The collapsed state is per view and is not saved.
- Fix: the Cancel text recognition button no longer stays visible after a scan load is replaced by another file. It shows only during scan recognition.
- Tests: collapse-player-e2e (Chromium 1280/390/320, mock speech), cancel-load-e2e.

## 1.0.25 (2026-11-26) - Slim upload strip

- Reader: the file box is now a slim one-line strip directly under the title (about 35px on desktop, 32px at 320 and 390px), with the explanation text below it. At 480px and narrower the label shortens to "Drop a file here". Choosing a file or dropping one works as before; a very long file name keeps the strip on one line and the Choose File button visible. The status line under the player shows a shortened name (about 20 characters, middle cut, extension kept) so the sticky player no longer grows to about 8 lines with a 100-character name; the full name is in the status tooltip and the file chooser.
- Tests: new upload-strip test (mock speech, 1280/390/320px, Settings open and closed): strip height at most 40px before and after loading, no horizontal overflow, compact status (at most 4 lines at 320px) with the full name in the tooltip, sticky player at most 40% (46% with Settings open) of the viewport, active sentence clear of the player. Scroll-sticky, read-from-here and Firefox layout tests pass.
- Limits: mock speech only, no audible-voice check, no physical phone check, Firefox native toolbar click not tested. At 320px the browser's own "No file chosen" text shortens to the end of the name; Choose File stays visible.

## 1.0.24 (2026-11-26) - Adversarial QA fixes

- Web pages: text drawn as a fallback inside canvas, object, embed, video and audio elements is no longer read; the visible text around them still is.
- Uploaded HTML files: the summary line of a details block is read as its own sentence instead of running into the text after it.
- Pages and files: control characters and the broken-text replacement character are removed before reading, so damaged or binary-looking text no longer produces stray sounds. Arabic marks, combining accents, emoji sequences, zero-width joiners and tabs/newlines are kept.
- Website bar: when switching language falls back to an online voice, the privacy notice is now shown before the first sentence is spoken with that voice (before, it appeared just after).
- Tests: new adversarial structure test (24 cases: nested boxes up to 400 deep, mixed layouts, malformed markup, a 2000-paragraph page, media fallbacks, details) in Chromium and Firefox (inert extraction, no audio); website bar test adds a nested-box page, rapid language/pause toggling and a notice-before-speech check for the online voice (mock speech); tab selection in two tests now picks the exact page. Unit tests 104.
- Known issue, unchanged: the body of a closed details block is still read, in pages and in uploaded files. Text positioned off-screen is also read (screen-reader-only pattern).
- Limits: mock speech only, no audible-voice check, no physical phone check, Firefox native toolbar click not tested.

## 1.0.23 (2026-11-26) - Responsive reader, website language selector

- Reader (PDF/text): cleaner layout with a sticky player, progress bar, A- / A+ text size (per view, not saved), automatic dark mode, higher text contrast, and an icon-only transport row on narrow screens (Settings toggle moves to the status row). Active sentence scrolls into view below the sticky bar.
- Popup: sectioned layout. The language default is English (United States); "Detect from the text" is still available.
- Web pages: the floating bar now has a visible language selector (English, Arabic Morocco, French). English is the default for reading from the toolbar and for right-click "Read from here". Switching language continues from the current sentence.
- Online voices: when you pick a language on the bar and the browser lists only online voices for it (Firefox reports all its speech voices as online), the first voice of that exact language is used and a notice says spoken text is sent to the browser's or system's voice provider. A voice of another language is never used; if no voice of that language exists the change is refused with a notice. No new permissions.
- The bar fits phone-width screens (wraps, 8px margin) and the page gets temporary bottom padding while it is shown, removed on Stop.
- Tests: new layout, scroll-sticky and website-bar tests (Chromium, mock speech) and Firefox layout and website-bar tests (real espeak-ng, dispatch assertions only). PDF robustness tests now use genuine invalid, blank, encrypted and truncated fixtures and fail if a fixture is missing.
- Limits: no audible-voice check and no physical phone check; Firefox headless cannot go below 500px wide (390/320px checked in Chromium only); Firefox native toolbar click not tested; website auto-follow scrolling not included; Arabic (Morocco) has no matching voice in the test Firefox.

## 1.0.22 (2026-11-26) - Page-reading fixes, right-click highlight

- Web pages: text directly inside div, section and table cells is read, once and
  in page order, also on pages with paragraphs. Without an article container the
  page is read block by block, skipping nav, sidebars and footers. Hidden text is
  not read, including on a page that has only hidden text.
- Class filter matches whole class tokens, not parts of words. If class filtering
  would remove most of a page with no article/main, it is turned off for that
  read. Uploaded HTML files drop class-marked boilerplate outside a real
  article/main (a block with 60% or more of the text is never dropped).
- A header inside an article (title, byline) and figure captions are read; site
  headers, navigation and share bars are still skipped.
- Open shadow roots (web components) are read only when the normal page has under
  200 characters of text, in page order. No highlight on that text.
- Right-click inside an embedded frame reads nothing and shows a note.
- Reader: after a right-click start, the highlight begins at the clicked word.
- Tests: div-text, shadow-dom, shadow-speech (mock speech), frameset, file:// and
  clear-data tests are new; e2e tests are standalone scripts (node test/<name>.js).
- Limits: Firefox local file tabs unsupported; native menu click not tested;
  OCR accuracy on synthetic degraded scans CER 16.75% / WER 47.59% (no real-scan
  data); the intermittent Firefox rejection on scan cancel is mitigated, not fixed.

## 1.0.21 (2026-11-26) - Right-click "Read from here"

- Right-click a word and choose "Read from here (ReadAloud)": reading starts at
  that word and continues to the end of the page text. A click inside a word
  starts at that word's first letter. Selection is ignored for this action and
  the saved resume position is skipped.
- Web pages: reads the article text of the page from the clicked word on. A click
  outside it (menus, sidebars), text drawn on a canvas, other sites' frames and
  the browser's built-in PDF viewer are not read; the page shows a short note
  instead of starting somewhere else. If the clicked text has changed or no
  right-click was recorded, nothing is read and the page says so.
- Reader page (PDF, HTML and text files): right-click a word in the text to start
  at that word and read to the last sentence. A normal click on a sentence still
  starts it whole.
- New permissions: contextMenus (the menu item) and access to all websites
  (top frame only) for a small script that remembers the position of the last
  right-click. It reads no page text, stores nothing and sends nothing.
- Language for this action is detected from the text (same detector as before).
- Checked: real right-click and the menu handler's entry point (not a physical
  menu click) in Chromium, Brave and Firefox ESR 153.8; reader page in all three.

## 1.0.20 (2026-11-25) - Language control in the toolbar popup

- The popup now has a Language control (Detect from the text, English (United
  States), Arabic (Morocco), French (France)) used by "Read this page" and "Read
  selected text". With "Detect from the text" the language comes from the text
  being read (same detector as the reader; Arabic needs a majority of Arabic
  letters), at the moment reading starts, never during speech. A language chosen
  by hand is always used. Voices match the region exactly; with no matching voice
  nothing is read, no other voice is used, and the popup names the language and
  lists the installed voice languages. A voice picked in the reader is used only
  if it speaks the language being read. The choice is not stored. Callers that
  send no language keep English (United States).
- Checked with message-protocol tests in Chromium and Brave and the real popup
  (in an iframe, not a physical toolbar click) in Firefox ESR 153.8.

## 1.0.19 (2026-11-25) - Repeated sentences fix, detected document language, French recognition

- Reported problem: sentences repeated during playback of an uploaded PDF.
  Cause: the reader refreshes the voice list while a file loads and whenever the
  browser reports a changed list, and each refresh re-applied the same voice,
  which restarted the sentence being read. Unchanged voice, speed and pitch now
  do nothing; a real change still applies. Checked with a playback-queue test
  (utterances equal sentences) in Chromium, Brave and Firefox. Before the fix:
  61 utterances for 60 sentences (Chromium), 10 for 5 (Firefox).
- Language control now offers English (United States), English (all regions),
  Arabic (Morocco) and French (France). Voices match the region exactly: a voice
  tagged only "fr" or "ar-SA" is not used for French (France) or Arabic
  (Morocco). With no matching voice the page says so, lists the installed voice
  languages, pauses, and uses no other voice.
- When a file is loaded (text, HTML, PDF, or recognised text of a scan) the
  language is chosen from its text: English, Arabic (needs a majority of Arabic
  letters) or French. It happens only at load, never during speech, and never
  replaces a language the user picked by hand. A note names the detected
  language. The toolbar popup (page and selected-text reading) has no language
  control yet and keeps English (United States) or the voice picked in the reader.
- Scanned-page recognition adds French data (packaged locally, no network).
  Synthetic degraded English benchmark: error rates unchanged (CER 16.75% vs
  17.40%), recognition about 19% slower (26.6 s vs 22.3 s, same session).

## 1.0.18 (2026-11-25) - Language control, online voices, recognition engine shutdown timing

- Reported problem: an English file was read with a French accent. Cause: the
  voice was the first installed local voice, whatever its language, and the
  utterance language was never set. Fix: the reader has a Language control next
  to Stop. English (United States) is the default; "English (all regions)" is
  the other choice; Arabic and French are listed as coming later. The voice
  list shows only voices of the chosen language. The program never picks a
  language from the document and never falls back to a voice of another
  language. With no voice for the chosen language, playback pauses with a
  message. The language choice is not stored.
- Online voices are listed automatically with local ones, labelled "online".
  The Allow/Disallow online voices buttons are removed. Selecting an online
  voice shows that spoken text is sent to the browser or system voice provider.
  The default pick is the first local voice in the language. If only online
  voices exist and the user has not chosen one, none is selected: the list shows
  "Choose a voice", Play (and page reading from the popup) is blocked with an
  explanation until the user picks one. A voice the user picked is kept.
- Connection loss: with an online voice in use, reading pauses and the page
  says so; on reconnect the voice list is refreshed (now, +1 s, +3 s) and
  nothing is restarted or switched. A chosen online voice missing from the
  list is not replaced: the list shows "Selected voice unavailable" and Play is
  blocked until it returns or another voice is chosen. A voice error keeps the
  position. Limits: the browser and OS decide which voices exist and how an
  online voice fails offline; the page cannot see the provider.
- Page reading from the popup: uses the voice picked in the reader, else
  English (United States) only; clear messages when none is available.
- Tests: voice-choice unit tests rewritten (8 cases, 99 total pass);
  test/voices-reconnect-chromium.js (simulated voices, real offline emulation);
  Firefox e2e checks the language list and real playback; popup flow test
  updated (stand-in voices, adapted transport).

- Cancel or a newer file now ends the scanned-page recognition engine 250 ms
  later instead of in the same instant, and the interface does not wait for it.
  Cost: a cancelled engine stays alive about 250 ms after Cancel (no new
  recognition starts in that time; one already running may finish).
- If Cancel or a newer file arrives while the engine is still starting, the
  engine is discarded when it finishes starting. Before, it stayed alive until
  the next load (found by code reading, then covered by test).
- Why: in a direct test in Firefox ESR 153.8, ending the engine in the first
  milliseconds of a recognition gave the unhandled rejection in 8 of 8
  attempts; 20 ms or later 0 of 2; after a 250 ms delay 0 of 6.
- Status: this is a mitigation. Absence of the console rejection in later runs
  is not proof the race is eliminated. See PROJECT_STATUS for run counts.
- New test: test/ff-cancel-resources.js (engine create/end/recognise counters).

## 1.0.17 (2026-11-25) - Scanned-page sentence boundaries; cancel guard

- On a scanned page, an Arabic line without final punctuation followed by an
  English line (or the reverse) is now two sentences instead of one. Lines
  with punctuation, wrapped lines in one script and mixed-script lines are
  unchanged.
- Scanned-page recognition checks for Cancel or a newer file before each of its
  internal recognition steps, and a superseded load no longer shuts down the
  recognition engine that a newer load is using.
- Known open issue: in Firefox ESR 153.8, cancel and replacement races on
  scanned files sometimes log one unhandled promise rejection from the bundled
  recognition engine ("postMessage ... is null") to the page console. It also
  occurs in v1.0.15. All functional checks still pass in those runs. Source
  located inside the engine's job chain; not fixed. Chromium and Brave: none seen.
- New tests: test/firefox-robustness.js (Firefox, document-state checks),
  test/firefox-ocr-measure.js, test/stress-scans-e2e.js.

## 1.0.16 (2026-11-25) - Scanned-page layout: columns and sideways pages

- Scanned pages with two or more text columns are now recognised column by
  column, so lines of neighbouring columns are no longer read across. Right to
  left pages read their columns from the right. Pages whose layout is unclear
  (for example a heading spanning the columns) are read as before.
- A page scanned sideways or upside down is detected when its recognised text
  does not look like words; the other orientations are tried and one is kept
  only if clearly more word-like. Normal pages are not retried.
- New test/stress-scans-e2e.js with a SYNTHETIC fixture (generated images, not
  real scans). Known limits: an Arabic line without final punctuation can merge
  with the next English line into one sentence, and the recognition engine can
  misread single letters (for example a hamza).

## 1.0.15 (2026-11-25) - Sentence splitting fixes (Arabic titles, lowercase continuations)

- Arabic titles "د." and "أ.د." no longer end a sentence when an Arabic name
  follows them.
- The fallback splitter (used only when Intl.Segmenter is missing) no longer
  splits before a lowercase letter. "fig" was added to the protected French
  abbreviations.
- test/segmenter.test.js now has 49 tests (synthetic corpus, Segmenter and
  fallback); the five-file npm test total is 98 of 98. Known ambiguous cases left alone: "etc." before a capital letter
  and "av. J.-C." before a capitalised word.

## 1.0.14 (2026-11-25) - Sentence splitting with Intl.Segmenter; PDF memory release

- Sentence splitting now uses Intl.Segmenter (sentence granularity) when the
  browser has it, with the locale chosen per paragraph in the order Arabic,
  French, English. Common English and French abbreviations, decimals and name
  initials are still protected, a lone closing quote or guillemet stays with
  its sentence, and paragraph breaks stay hard boundaries. Without
  Intl.Segmenter the previous regex splitter runs with the same protections.
  Both page reading and the reader use it.
- PDF documents are now released after text extraction (the parsed document
  was never destroyed before). Brave 1.78.102, 5 repeated loads of an 8-page
  synthetic scan: whole-browser memory after each load rose 1117, 1146, 1177,
  1212, 1216 MB before the change and stayed 1080, 1078, 1089, 1101, 1080 MB
  after it (one run each; Chromium swings by 100+ MB between loads, so no
  change is claimed there).
- Tests: unit suites now five files, 60 tests (new test/segmenter.test.js runs
  French, Arabic and mixed fixtures on both the Segmenter and fallback paths);
  in-browser English/French/Arabic splitting checks on Chromium, Brave and
  Firefox ESR; all earlier e2e suites re-run on the final code.

## 1.0.13 (2026-11-25) - Local text recognition (OCR) for scanned PDFs

- PDF pages that have no text layer are now recognised on the device, so
  scanned English and Arabic PDFs can be read aloud. Pages that do have a
  text layer keep the existing extraction; a PDF with both kinds of page uses
  each method per page. A "Cancel text recognition" button appears while a
  scanned page is being processed.
- Added packaged files under vendor/tesseract: tesseract.js 5.1.1 and
  tesseract.js-core 5.1.1 (both Apache-2.0) and English + Arabic "best"
  language data, 4.0.0 (@tesseract.js-data, wrapper MIT; models Apache-2.0).
  License files ship with them. Nothing is downloaded at run time and no page
  image or text leaves the device.
- Manifest: added an extension-pages content security policy,
  `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'`. The only
  relaxation is permission to compile the packaged WebAssembly; remote
  scripts are still blocked. Permissions are unchanged (activeTab, scripting,
  storage); no host access.
- Replacing a file (or cancelling) while recognition is running stops the
  recognition and discards its output; the old file can no longer overwrite
  the new one. The recognition worker is shut down after each load, on cancel
  and on error.
- Tests (test/ocr-e2e.js, plus a block in the Firefox ESR e2e): scanned
  English, scanned Arabic, mixed text+scanned PDF, replacement race, cancel
  and cleanup. The Chromium and Brave run also separates packaged-resource
  loads (worker, WASM, English and Arabic data) from external requests: 0
  external requests, with the browser unable to resolve any external host.
  Scanned fixtures are rendered from text, not photographs: results show the
  engine on clean, large type, not accuracy on real scans.

- Added after publication (tests only, runtime files unchanged): Firefox ESR
  now also plays recognised English text to the end through the real speech
  stack; the unmodified-popup message test was re-run on v1.0.13 (Firefox ESR
  153.8 and Developer Edition 162.0b1, PASS); test/ocr-accuracy.js measures
  error rate, time and browser memory on two synthetic 8-page degraded
  fixtures (not real scans). Mild: 5.8% character / 17.5% word error in both
  Chromium and Brave 178; severe: 17.4% / 48.2%. About 2.4-3.9 s per page.
  Browser memory rose about 190-250 MB at peak; it returned to the starting
  level in Chromium but stayed about 170 MB above it in Brave 1.5 s after
  loading finished. Render scale matters (mild fixture: 1.5x 3.2%, 2x 5.8%,
  3x 11.1% character error); it was left at 2x.

## 1.0.12 (2026-11-25) - HTML file upload in the reader

- The reader now opens .html/.htm files. The file is parsed locally with
  DOMParser into an inert document (no script runs, no image, stylesheet,
  frame or other sub-resource is fetched, no markup is inserted into the
  reader); only text is taken. Navigation, headers/footers, forms, hidden
  elements, scripts, styles, SVG and embedded objects are excluded, and the
  main/article region is preferred when present. No new permissions, no
  new dependencies, no network.
- Starting to load any file now drops the previous document first, so Play
  pressed while a new file is still loading can no longer replay the old one.
- `npm test` now runs all four unit suites (49 tests); previously the script
  listed only two files (31 tests).
- Tests: Chromium and Brave e2e and Firefox ESR e2e load a markup fixture
  containing scripts, event handlers, remote image/stylesheet/iframe/object
  references, a meta refresh, hidden text and a javascript: link. Readable-text
  checks and the separate inertness checks (0 requests to a local counting
  server, no script ran, no markup inserted) both pass; Firefox also starts
  real-voice playback of the parsed text.

## 1.0.11 (2026-11-25) - Firefox production message transport fix

- The popup now installs a small message dispatcher from a function-injected
  script before injecting the reader files. Firefox (ESR 153.8 and Developer
  Edition 162.0b1 in the test environment) does not deliver runtime messages
  to listeners registered by file-injected scripts - root cause unknown -
  while function-registered listeners do receive them. The dispatcher
  delegates to the same production handler, is idempotent (repeat clicks and
  reinjection after reload never stack listeners), and the reader's own
  listener defers to it, so every message is handled exactly once on every
  browser. No permission changes.
- The Firefox message-flow suite now drives the REAL popup unmodified (loaded
  in a test iframe, real button clicks) instead of a test-only message
  bridge: gate refusal, read after opt-in, reload + resume at the saved
  sentence, selection-only reading, and the speed slider all pass through the
  unmodified production path on both Firefox ESR 153.8 and Developer Edition
  162.0b1.
- scripts/check-package.sh: automated package-content check (rejects
  developer-only files and unlabeled developer commands in the runtime zip;
  manifest version must match the zip version).

# Changelog

## 1.0.10 (2026-11-25) - Cycle 7: fixes confirmed from the owner's independent audit of v1.0.7
- Reproduced and fixed (B15, medium): after a failed file load (empty/unreadable), the previous document's speech queue stayed alive - Play replayed the old document while the interface said the new file could not be read. Present in v1.0.7 through v1.0.9 (same code path). A failed load now clears the engine queue, rendered text and position key. Regression in the Chromium 160 / Brave 1.78.102 e2e (load PDF, fail a load, Play stays dead).
- Reproduced and fixed (B16, low): the speech watchdog interval was never disarmed on natural completion (only on stop/load/error), leaving an idle timer running. Present in v1.0.7 through v1.0.9. Natural completion now disarms it. Unit-tested with an armed watchdog (49 total).
- Fixed (B17, low): the README shipped in the runtime zip advertised npm test/lint commands that only exist in the full source tree; it now says those apply to the developer archive.
- The audit's other two items are not defects: HTML file upload was never in the requirements (F1-F11 cover web pages, selections, PDF and plain text) and scanned-PDF OCR was an explicitly declared limitation - both are now owner-requested additions, tracked for the next cycles.
- Verified: 49/49 unit; Chromium 160 e2e PASS; Brave 1.78.102 e2e PASS; Firefox ESR 153.8 e2e PASS (real audio); Firefox message-flow suite PASS on ESR 153.8 and Developer Edition 162.0b1.

## 1.0.9 (2026-11-25) - Cycle 6: protocol coverage + sentence-splitting fixes
- Coverage: the Firefox message-flow suite now also exercises READ_SELECTION (clean refusal with no selection; reads only the selected text - 1 of 5 page sentences) and SET_RATE (acknowledged; audible effect needs real speech, unavailable on web pages here), over the adapted transport on both Firefox ESR 153.8 and Developer Edition 162.0b1. All prior assertions unchanged.
- Fixed (B13): sentence splitting missed the boundary when a closing quote followed the period - "He said 'Stop.' She left." stayed one sentence. Splits now happen after sentence punctuation plus closing quotes. Parentheses are deliberately excluded: a period inside parens is usually mid-sentence.
- Fixed (B14): initials in names split wrongly - "He met J. R. Tolkien." became three sentences. A standalone capital + period before another capital is now protected. 3 new unit tests (48 total).
- Verified: 48/48 unit; Chromium 160 e2e PASS; Brave 1.78.102 e2e PASS; Firefox ESR 153.8 e2e PASS (real audio); Firefox message-flow suite PASS on ESR 153.8 and Developer Edition 162.0b1. All classification wording from 1.0.7/1.0.8 stands.

## 1.0.8 (2026-11-25) - Cycle 4: defect fixes from a full autonomous code review
- Fixed (B9): Space on a focused reader sentence sought AND immediately paused - the sentence's keydown handler and the page-level shortcut handler both acted on the same event (Enter was fine; the B8 test only covered Enter). The page-level handler now skips already-handled events. Regression asserted in the Chromium 160 / Brave 1.78.102 e2e (synchronous dispatch check) and in the Firefox ESR 153.8 e2e with real audio ("Sentence 3 of 5 - speaking").
- Fixed (B10): choosing "Browser default" after picking a voice did not persist - a null voiceURI was silently ignored, so the saved voice returned on reload. Settings saves now apply keys that are present (explicit clears included) and leave absent keys untouched, so popup rate-only saves still never wipe the voice or the opt-in. 3 new unit tests (45 total).
- Added (B11): the online-voice opt-in is now revocable - "Disallow online voices" appears while it is active; revoking hides online voices, clears a saved online voice, stops playback when no local fallback exists, re-blocks behind the same gate, and persists. Runtime-verified in the Firefox e2e: blocked -> opted in -> revoked -> blocked again -> re-opted in, real audio after.
- Fixed (B12): web-page reading no longer blips sentence 1 before jumping to a saved resume position; the position is looked up before playback starts.
- Second-engine checks from this cycle: the Firefox message-flow suite passes on both Firefox ESR 153.8 and Firefox Developer Edition 162.0b1, and the message-delivery failure (tabs.sendMessage to executeScript-injected listeners) reproduces identically on both - so this is a genuine transport compatibility risk, not attributable to this sandbox alone and not an ESR quirk. Whether the unmodified toolbar-button-to-page flow works on a desktop Firefox installation remains an open, unresolved check. Attempted real system speech for Chromium/Brave via speech-dispatcher (headless, headful/Xvfb, --enable-speech-dispatcher): 0 voices in every mode, so the simulated-callback qualification on B3 stands.
- Verified: 45/45 unit; Chromium 160 e2e PASS; Brave 1.78.102 e2e PASS (incl. B3 web-resume wiring with simulated speech callbacks over the unmodified transport); Firefox ESR 153.8 e2e PASS (real audio 5/5, revoke flow, Space regression, resume); Firefox message-flow suite PASS on ESR 153.8 and Developer Edition 162.0b1 (adapted transport - classifications from 1.0.7 unchanged).

## 1.0.7 (2026-11-25) - Cycle 3 part 5: Firefox popup path fix + opt-in status fix
- Fixed a real Firefox correctness bug in page reading: Firefox resolves scripting.executeScript file paths relative to the calling page, so the popup's relative injection paths failed there; paths are now root-absolute ("/shared/store.js" etc.) in popup/popup.js and the tests. Chromium-family behavior unchanged (re-verified after the change).
- Fixed a stale status: after "Allow online voices", the reader's paused-playback explanation (which points at the now-gone Allow button) is cleared. Regression asserted in the Firefox e2e: the blocked explanation must be gone right after opt-in.
- content/read-page.js: the message switch is now a named handler, also exposed as window.__readAloudMessage (invisible to pages, like the existing extraction hook). No behavior change.
- New Firefox message-flow test (test/firefox-msgflow.js): exercises the production message protocol and handlers (exact inject-file list, READ_PAGE / STATE / STOP) against a real localhost page in Firefox ESR 153.8. Verified: the voice gate blocks without opt-in ({ok:false, reason no-local-voice, onlineCount 2} against a controlled all-remote voice list, because this environment exposes 0 voices to web-page contexts), reading starts after opt-in (5 sentences), STATE reports speaking 1/5, STOP works, the web position save/load round-trips under the origin+path key (no query string), and a seeded-position reload/resume check: with a saved position seeded at sentence 3, a real page reload + re-injection, READ_PAGE resumes at that sentence. This is seeded-position coverage over the adapted transport; the full live-reading save/reload/resume loop (positions advanced by real speech events during reading) remains uncovered in this environment.
- Classification: this is production-handler/protocol coverage with an ADAPTED TRANSPORT, not end-to-end popup-flow verification. In this test environment Firefox does not deliver tabs.sendMessage to listeners registered by scripting.executeScript-injected scripts (7 routes tested: files, func, manifest-declared, eval async/sync, dynamic import; declared and direct-func listeners receive messages, async sendResponse works, injected-script listeners never do), so the harness substitutes that delivery hop with a func-registered dispatcher into the production handler. Cross-checked 2026-11-25 on a second engine generation: the same failure reproduces on Firefox Developer Edition 162.0b1 (files-injected listener probe hung; func and manifest-declared probes answered; the full adapted-transport suite passed there too), so this is not an ESR-153.8-specific quirk. With two engine generations failing identically, this is a genuine transport compatibility risk, not attributable to this sandbox alone; whether the unmodified toolbar-button-to-page flow works on a desktop Firefox installation is unresolved (the same flow passes unmodified in the Chromium 160 and Brave 1.78.102 e2e).
- Web-resume coverage added (test-only changes: e2e scenario B3 + timed mode in the mock-speech fixture): on Chromium 160 and Brave 1.78.102 the production save/reload/resume wiring is exercised over the UNMODIFIED popup transport - reading stops mid-page with a real saved position under the origin+path key (sentence 6 of 8), the page is really reloaded, and READ_PAGE resumes at the saved sentence. Qualification: positions were advanced by simulated speech callbacks (the mock-speech fixture), not audible speech - this is wiring coverage, not proof of real speech-event delivery. On Firefox, web resume is covered by the seeded-position reload check over the adapted transport (web contexts see 0 voices there).
- Verified: 42 unit tests; Chromium 160 e2e; Brave 1.78.102 e2e; Firefox ESR 153.8 e2e (incl. the new opt-in regression); Firefox message-flow suite PASS on both Firefox ESR 153.8 and Firefox Developer Edition 162.0b1.
- Validation note (2026-11-25, no code change): attempted to replace the Chromium/Brave simulated speech callbacks with real system speech - both binaries link libspeechd, but neither Chromium 160 nor Brave 1.78.102 enumerates any voice in this environment (headless, headful under Xvfb, and with --enable-speech-dispatcher, against a running speech-dispatcher + espeak-ng stack that Firefox uses successfully). The simulated-callback qualification on the B3 web-resume result therefore stands unchanged; audible speech-event delivery on Chromium/Brave remains a real-device check.

## 1.0.6 (2026-11-25) - Cycle 3 part 4: local storage + voice privacy
- Reading progress and settings, on this device only (user-approved scope): the reader resumes a PDF/text file where you stopped (keyed by file name+size), web-page reading resumes by page origin+path (query strings never stored), and voice/rate/pitch choices persist. Positions store a sentence index only, capped at 50 entries with 90-day expiry; new "Clear saved data" button in the popup wipes settings+positions. No document text is stored; chrome.storage.local only, no sync, nothing leaves the device. Adds the "storage" permission (local).
- Voice privacy: local-only is the enforced default, not a preference. The voice list labels every voice local/online; online voices are hidden until a deliberate "Allow online voices" choice, and without it playback pauses with an explanation instead of silently using a remote voice. The opt-in shows the disclosure that spoken text is sent to the voice provider. The ambiguous "browser default" entry is only offered after opting in, and a saved online voice can never bypass the gate. No remote speech services were added: the extension only ever uses the browser's own speechSynthesis voices.
- Verified: 42 unit tests (storage module, voice-choice gate, extraction, engine); Chromium 160 + Brave 1.78.102 e2e incl. settings persistence across reload and Clear-saved-data; Firefox ESR 153.8 runtime incl. playback blocked without opt-in, disclosed opt-in, full audio playback (5/5 sentences), position resume on re-upload (resumed at sentence 5 of 5), pitch/pause/resume/stop, hyphenation, chunking, content-script extraction.
- Environment note: this test environment's speech stack (espeak-ng via speech-dispatcher) exposes 8611 voices, all marked remote by Firefox (8611 unique names/URIs, verified; environment-specific, not desktop-representative). Chromium/Brave headless expose 0 voices. The local-available path is unit-tested (7 chooseVoice cases); the no-local case is additionally runtime-verified in Firefox.

## 1.0.5 (2026-11-25) - Cycle 3 part 3: discoverability + Firefox coverage
- Reader shows a shortcuts hint line and every control has a descriptive title (Space/arrows/Esc; click a sentence to read from it).
- Test enablement: content/read-page.js message-listener registration guarded + extraction exposed as window.__readAloudExtract (invisible to pages in the isolated content-script world). Real-Firefox content-script extraction now verified: article + complex-page fixtures pass in Firefox ESR 153.8 (extraction only; the message flow stays covered on Chromium/Brave). Web fixtures shared in test/fixtures/pages.js.
- Verified: 27 unit tests, Chromium 160 + Brave 1.78.102 e2e, Firefox ESR 153.8 runtime (reader path + content-script extraction).

## 1.0.4 (2026-11-25) - Cycle 3 part 2: shortcuts + follow-along highlight
- Reader keyboard shortcuts: Space toggles play/pause/resume, Left/Right move a sentence, Escape stops (ignored while a form control has focus). Stop now clears a sticky speech-error message.

- Reader: when a voice failed, the reason was written to the status line and then painted over a moment later by routine text - a recognition line, or "Loaded ... Press Play" once a document finished loading. For that moment the reader showed "Press Play" instead of the reason it had stopped. A speech error now outlasts recognition lines, appended pages and routine status, and it is cleared by the user acting on it: Play, Stop, or opening another document. Progress, recognition and file status keep updating underneath; they just no longer paint over the reason.
- Tests: with a Piper failure injected at speechSynthesis on the built package, the notice stays on the status line through a failed retry and until a new document is opened, where the ordinary file status takes over; Stop stays disabled throughout and the reader never restarts into the failure by itself. Two limits: the failure is injected at speechSynthesis, so this proves the reader's response rather than Piper's ability to fail, and the notice surviving a page arriving mid-scan is code-read rather than driven, because the test machine kills a tab that holds a voice and the OCR worker at the same time - the recognition line now goes through the same guard.

## 1.0.64 (2026-12-26) - A voice failure says what went wrong

- Reader: when a Piper voice failed, the reader's own error handler threw before it could report the cause, because it referred to two variables that were never declared anywhere in the file. What the user saw was the handler's own exception, "mySeq is not defined", instead of the message that says what is wrong with the voice and what to do about it. Both variables are now declared, one per utterance, and the handler reports the real message. Nothing about how anything sounds changes.
- Tests: a new unit test makes a Piper voice failure fire and asserts that the message reaches the error report. It fails on 1.0.63, where the handler throws and the message never arrives (1 of 13 in the engine test file), and it passes on this build, where the suite is 179 of 179.

## 1.0.63 (2026-12-26) - A long sentence breaks at a comma when one is in reach

- Reader: a sentence longer than the 260-character cap is spoken in pieces, and the cut inside it used to fall wherever the last space before the cap happened to be. 1.0.62 stopped that space from stranding a determiner, a preposition or an auxiliary; this release puts the break at a clause mark when the sentence has one, a comma, semicolon, colon or spaced dash at or after the 150-character floor. The last piece of the chunk then ends on punctuation, which the voice reads with continuation intonation instead of a fall.
- Reader: the two chunk texts, before and after. "These are my enticements, and they are sufficient to conquer all fear of danger or death and to induce me to commence this laborious voyage with the joy a child feels when he embarks in a little boat, with his holiday mates, on an expedition of discovery up" / "his native river." becomes "...with his holiday mates," / "up his native river." The break moves from a word in the middle of a phrase to the comma before it.
- Tests: on four books, of the boundaries inside sentences longer than the cap, those ending on a clause mark rose from 18 to 109 and those ending on a bare word fell from 148 to 65; the ones ending on a determiner, preposition or auxiliary fell from 4 to 2. The pause at the break did not change: 120 to 220 ms before and 130 to 260 ms after, median 150 ms in both, measured on a matched two-sentence recording made with the local voice before and after, which also carries a sentence whose cut does not move as a control. The comparison supports a different cut placement and no change in pause length; it says nothing about throughput or reading speed.
- Cost, plainly: 959 chunks become 981 on those four books, 22 more text chunks, 2.3%, and the mean chunk falls from 201.3 to 196.8 characters. The cut rule's floor and cap are unchanged, and the sentence lists are identical, as they must be for a chunking change. A chunk can still end shorter than the floor when it carries the tail of a sentence; that was true before this release too.

## 1.0.62 (2026-12-25) - A long sentence no longer stops in the middle of a phrase

- Reader: a sentence longer than the chunk cap is cut at a space, and the cut used to fall wherever the last space before the cap happened to be. When that space left a determiner, a preposition or an auxiliary at the end of a chunk, the voice stopped between a word and what it belongs to: "so many months are" then "requisite", or "of Leviathan, by many" then "nations and generations". The cut now steps back over such a word, or forward past it when stepping back would leave too short a chunk, so the stop lands at the edge of a phrase instead.
- Reader: the two cases that prompted it, as they are spoken before and after. Frankenstein: "...so many months are" / "requisite; or by ascertaining the secret of the magnet..." becomes "...so many months" / "are requisite; or by ascertaining the secret of the magnet...". Moby-Dick: "...sung of Leviathan, by many" / "nations and generations, including our own." becomes "...sung of Leviathan," / "by many nations and generations, including our own."
- Tests: on four books, the interior cuts - the cuts inside sentences longer than the cap, which are the only mid-sentence cuts this reader makes - that ended on a determiner, preposition or auxiliary fell from 56 of 121 (46.3%) to 2 of 121 (1.7%): determiners 32 to 0, auxiliaries 10 to 0, prepositions 14 to 2. Per book, stranded over interior: Pride and Prejudice 23/42 to 1/42, Frankenstein 18/36 to 0/36, Sherlock Holmes 4/12 to 0/12, Moby-Dick 11/31 to 1/31. In sentences, that is about one sentence in forty becoming about one in a thousand, and only among sentences longer than 260 characters, which is 5% of sentences in those books.
- Tests: the sentence lists are untouched, as they must be for a chunking change - the four documents at 302, 354, 1,049 and 104 sentences and the 194-page RFC at 3,027, identical to 1.0.61. Two paragraphs recorded with the local voice, before and after, came out 42.6 s and 42.2 s with the same two sentences and no page errors; neither recording contains a silence of a quarter second or more, so what changed is which word the voice stops after, not the length of any pause.
- Limit: the worst case is the old chunking. A cut moves at most 24 characters, a chunk never falls below 150 characters, and the cap stays at 260, so no chunk grows past it and none becomes short enough to sound clipped. Two cuts still land on a preposition ("after his", "before him") where the budget or the floor left no better place to put them. Only the hard split of an over-long sentence is affected; sentences under the cap are chunked exactly as before.

## 1.0.61 (2026-12-24) - A sentence continued across a page edge is joined, and a rewritten list waits for a pause

- Reader: when the text recognised so far splits into sentences that differ from what the reader has already been given, the new list is held and swapped in at the next pause or idle instead of being appended. Two things come from that: text which does not extend what was split no longer duplicates, and a sentence continued across a page edge - "We spoke with Dr." then "Smith before lunch." - is joined instead of being read as two.
- Reader: the swap never happens while a voice is speaking. The playhead is carried by matching the sentence text and preferring the same index, because a document can repeat a sentence word for word and the first textual match would take the reader backwards. On the sentence that gets joined it stays on that sentence as it grows, on a sentence after the join it stays on the same text even when the index shifts, and a repeated sentence keeps the occurrence the reader was on.
- Tests: four probe cases on the built package. A single-newline seam joins the abbreviation while the reader is idle; the same text while speaking holds the replacement until the pause and then applies it; a plain extension still appends; and a text that is not an extension replaces the list once, with no duplication. Three playhead cases: index 1 stays on its sentence as it grows, index 2 stays on the same text with the count unchanged, and a join that reduces the count moves the playhead from index 3 to index 2 on the same words, with the numbering following it.
- Tests: what reaches the voice after a swap, on the built package. A drained reader with playback intent on starts at the current sentence once - "C three. joined." - with no repeated prefix. A document whose sentence text repeats keeps the occurrence the reader was on: the same-index rule lands on index 2 where the first-match rule landed on index 1, measured on the two builds side by side. A paused reader gets the new list with no play call at all. A speaking reader gets no swap until the pause.
- Tests: unchanged against 1.0.60 on the same fixtures - the boundary series 215, 146, 105, 465 with the same ten sentences, the one-sentence page at 4 sentences, 4 audio starts and 3 splitter calls carrying 227 characters, and the unit suite at 178/178.
- Tests: on the harness that can hold a scan, against 1.0.60 as the control. A first page carrying one line with no full stop shows that line, enables Play and carries on into the next page with one press. The drain fixture resumes at "Sentence 3 of 109" with the highlight on the first new sentence and no repeat. A five-page true OCR scan with four appends after playback started grew the numbering only, kept the spoken sentence's index and its text, kept the highlight on the voice, and ran to 15 of 15 with no page errors.
- Scope: the playhead mapping is defensive. On the OCR pipeline a replacement does not fire in practice - pages are joined by a blank line, which the splitter treats as a paragraph break, so nothing the recogniser emits rewrites a sentence it has already given the reader - and the mapping exists for the seams where a rewrite can happen. Two scan runs and a direct splitter test agree on that.
- Limit: on an ordinary scan the swap does not fire at all. A blank-line seam is a paragraph break in the splitter, so a page boundary cannot rewrite a sentence that was already emitted - measured on the five-page scan above, where no replacement was applied. It exists for the single-newline seam and for the fallback where the text does not extend what was split. When it does fire, a join reduces the sentence count, so the numbering under the text changes at that moment ("Sentence 4 of 4" becomes "Sentence 3 of 3") and the list is re-rendered once, at a pause; the playhead itself stays on the same words in every case measured. The abbreviation case is proven by probe rather than end to end, because an image page whose recognised text ends without a newline could not be built here. The 1.0.60 saving still applies only where the seam between pages is a blank line.

## 1.0.60 (2026-12-23) - A scan is split whole far less often while it is being recognised

- Reader: while a scan is being recognised, the splitter is handed only the text that is new, when the seam between two pages is a blank line - the one place the splitter is guaranteed to break a sentence whatever follows it. On the boundary fixture the calls went 215, 215, 361, 466, 465 (1,722 characters) to 215, 146, 105, 465 (931 characters), with the sentence list unchanged. Where a document's pages are joined by a single newline the whole text is still split, as before, so this is not a claim about every scan: it is about the seams it covers.
- Reader: one split per hand-over. The reader recorded what it had split only after starting the new sentences, and starting them fired a progress event that came straight back into the same function and split the same text a second time. It records first now, which removed a whole duplicate split - the repeated 215 in the series above - rather than shaving it.
- Tests: the boundary series and sentence list above, on the built package against 1.0.59 in the same session. A scanned page carrying one sentence keeps Play working: 4 sentences, 4 audio starts, 3 splitter calls carrying 227 characters, against 5 calls and 387 characters on 1.0.59. A first page carrying one line with no full stop still shows that line, enables Play, starts speaking while the queue holds only that line, and carries on into the next page with one press; the same four checks hold on 1.0.59. Unit suite 178/178.
- Tests: a text PDF never enters this path. The 194-page RFC recorded no progressive split at all and the same 3,027 sentences as 1.0.59, so this release is about scanned documents only.
- Tests: an abbreviation at a page edge is not made worse and not fixed here. A scanned page ending "We spoke with Dr." followed by a page starting "Smith before lunch. Next topic." produces "We spoke with Dr." and "Smith before lunch." as separate sentences, where the whole text gives "We spoke with Dr. Smith before lunch." That is what 1.0.59 already does on the same fixture, list for list, because the progressive reader appends what each page yields and never re-joins it. This release does not cut at a full stop, so it adds no new case of it.
- Limit: the saving needs a blank line at the seam, so a document whose pages are joined by a single newline is split whole, as before. The fallback for text that does not extend what was split is still the old path: it appends what the new split yields and neither checks the prefix nor replaces the list at a pause, so the non-prefix case is open. The boundary between two recognised pages is still protected by the blank line that joins them, as in 1.0.56, not by anything in the code. Joining an abbreviation across a page edge needs the list replaced at a pause, which is the open item.

## 1.0.59 (2026-12-23) - Reading carries on however it was started, and a voice error is not retried on its own

- Reader: playback started with the Space key now carries on when the rest of a scan arrives, as playback started with the Play button already did. Space goes through the same handler as the button, so it also picks up the button's behaviour when a document is read from a marked position.
- Reader: starting playback by clicking a sentence, by pressing Enter or Space on a focused sentence, or from the word menu records the request the same way Play does, so those carry on too instead of stopping at the first drain.
- Reader: an idle reached because the voice failed now ends that request, so a page of text arriving later cannot start playback into the same error. Pressing Play again asks for it afresh, once the voice is fixed.
- Tests: Space to play, the queue drains, the next page arrives: the reader resumed at the first new sentence. Click to play, then a drain: resumed. Space, then Pause on the last sentence before the drain: stayed silent. Space, then Stop at the drained moment: stayed silent. On the shipped 1.0.58 the same Space run stayed silent, so the gap was real and this closes it. At a drained moment the reader offers no Pause control, so pausing during a drain means pausing on the last sentence before it, which is what was run.
- Tests: the retry guard was proven by probe rather than by a real voice failure, because a Piper failure cannot be forced on demand here. Driving the append path with the request set, a speech error set and the engine idle, playback was not started; with no error it was started once; with no request, and with the engine speaking, it was not started. The same probe on the shipped 1.0.58 started playback in the error case, which is the fault this closes.
- Tests: the four documents and the 194-page RFC split into the same sentences as 1.0.58 - 302, 354, 1,049, 104 and 3,027; the one-sentence page still plays, 4 audio starts, ending at "Sentence 4 of 4"; unit suite 178/178.
- Limit: the resume still depends on the blank line between two recognised pages to keep a boundary sentence whole, as in 1.0.56, not on anything in the code. A tab put in the background carries on reading rather than pausing itself, which is the intended behaviour for a reader the user started and did not stop, but it is worth knowing. The retry guard covers playback the reader itself started; a voice failure that leaves the engine in "speaking" rather than idle is outside it.

## 1.0.58 (2026-12-22) - Play works again on a one-sentence page, and reading carries on when the next page arrives

- Reader: the held-back sentence introduced in 1.0.57 is reverted, and the reader behaves as it did in 1.0.56. The guard kept the last sentence of a partly recognised page out of the reading queue until its ending was known, which was safe for the text but left nothing to play when the first recognised page carried a single sentence: the page stayed on "Loading", Play stayed disabled, and nothing happened until a second sentence arrived. A reader that looks stuck is worse than the fault the guard prevented, so the guard comes out until a version that keeps Play working is proven.
- Reader: when the reading queue runs dry while the rest of a scanned document is still being recognised, the reader now carries on by itself as soon as the next page's text arrives. Before this it stopped at the end of what it had, said so, and waited for a second press of Play. It resumes only if the user had started it and has not pressed Stop or Pause since: those two end the intent, and loading a new document clears it. A paused reader stays silent when text arrives, and a reader whose tab was put in the background keeps its intent, so it is audible again when the tab comes back. Stop stays enabled while the reader is waiting for the rest of a scan, so it can be pressed at the drained moment to cancel the resume; it goes back to disabled once nothing is playing and nothing is wanted.
- Tests: the reader keeps the 1.0.56 text path and adds two changes on top, and it splits the same four documents and the same 194-page RFC into the same sentences as 1.0.56, run in the same session and compared sentence by sentence: 302, 354, 1,049 and 104 sentences, and 3,027 for the RFC, all identical. The boundary fixture gives ten sentences with the queue equal to the page in both builds, and 15 audio starts in both. Unit suite 178/178.
- Tests: the resume, on a build with the change, one run per case, no page errors. A queue that drained at "Sentence 2 of 2" with 5 audio starts spoke again on its own when the next page's text arrived 11.7 seconds later, starting at the first new sentence, "Sentence 3 of 109", with no repeat of what had already been read, and ran to the end with 32 starts. Stop during that drain, with two pages arriving afterwards: silence, the start count stayed at 3. Pause during the drain, with a page arriving afterwards: silent, and the reader ended idle rather than staying literally paused. A tab put in the background during the drain resumed and was audible while backgrounded, 31 starts.
- Limit: the boundary between two recognised pages is still protected only by the blank line that joins them, as in 1.0.56, not by anything in the code; holding the sentence back from the queue without disabling Play is still open. Resuming after Pause ends idle rather than literally paused, and a backgrounded tab carries on reading, which is the intended behaviour for a reader the user started and did not stop, but it is worth knowing.

## 1.0.57 (2026-12-22) - A sentence that runs over a page break is spoken once, whole

- Reader: while a scanned document is still being recognised, the sentence at the end of the text recognised so far is held back until the next page arrives, then spoken once and in full as soon as its ending is known. Before this, that sentence reached the reading queue as soon as it appeared and stayed correct only because recognised pages are joined with a blank line, which forces a sentence boundary at the page break; holding it back makes that a property of the code rather than of that blank line. This change was reverted in 1.0.58, see below.
- Tests: a three-page fixture, two image-only pages whose sentence runs from the foot of the first to the head of the second, then a text page, with Play pressed before the second page is recognised. What was handed to the reading queue was recorded directly rather than read off the page. Before the change, with the newline that separates recognised pages removed, the second half of that sentence never reached the queue and never appeared on the page: nine sentences against ten. After the change the sentence is queued once and whole, the page and the queue agree, and playback reaches the last sentence and stops on its own. On the same fixture with the page separator as it ships, ten sentences before and after, queue equal to page, no restart. The four documents keep their exact lists, 302, 354, 1,049 and 104 sentences, and the 194-page file opens in about the same time as before.
- Limit: the fix is proven on one fixture and its variant, on Chromium with a Piper voice. Two things are named here rather than left unsaid: 39 sentences of the 194-page RFC still carry header or footer text, on pages where it is extracted on the same line as body text, and the furniture rule also removes a body line that genuinely repeats at a page edge on half the pages, such as a refrain, a repeated heading or boilerplate. The second is the rule doing what it was built to do, not a defect, but it costs a sentence. The recognition path still splits the whole accumulated text once per page, which is wasteful on a long scan; that is a separate change and is not in this release.

## 1.0.56 (2026-12-21) - Page furniture is no longer read out, and a long document opens in about a second

- Reader: text taken from a PDF no longer includes the running header, the running footer or the page number. Furniture is recognised by where it sits and by how often it comes back, never by being short or by containing digits: the line has to be one of the first two or last two lines of its page, either in the outer 15% of the page or outside the page's main text block, and the same words with the digits normalised have to appear on at least three pages and on half the pages. A page number is recognised by its shape instead (3, - 3 -, Page 3, 3 of 12, iii) and dropped once three pages of the document carry one in a margin. A one-word running head of at least twelve characters at the top of the page ("Introduction") counts as furniture too, and the page number printed on the next line goes with it.
- Reader: a line that is part of a text block is left alone, so a column heading near the top of a two-column page survives, and a number alone in the middle of a page is never treated as a page number, so a formula keeps its numerator. Both were found on real documents: the first version of this rule dropped "1" from a displayed 1/sqrt(dk) on an arXiv paper, and an earlier attempt at stripping the end of the last lines took the tail off real body sentences.
- Tests: unit suite 178/178 on the final tree, eight of the tests new. Real documents downloaded rather than fixtures, on the built package: RFC 9110 HTTP Semantics, all 194 pages of the published file (A4, sha256 60b30efa1048900833d1758440247fe8ac85a3134f2327388dcb24e07d814c89), 3,233 sentences to 3,027 with the sentences carrying header or footer text down from 272 to 39; the same document's twelve body pages alone, 313 to 302; arXiv 1706.03762, fifteen pages, 362 to 354, only the bare page numbers; IRS Publication 17, twelve body pages, 1,055 to 1,049 with none of its footer left; Unicode Standard 15.0 chapter 1, 104 to 104 with its running heads down from six to one and the chapter title still spoken. Opening the 194-page document takes 65.8 seconds against 67.1 seconds before the change, so the pass is inside the noise of a document that size.
- Reader: a long text PDF opens in about a second instead of waiting for the whole document. The reader was handing the text extracted so far to the sentence splitter after every page, so a 194-page document was split 194 times over a growing document; the text is now handed over once, when the extraction of that run ends. The text itself does not change: on the 194-page file the sentence list is identical, sentence for sentence, to the version before this.
- Reader: a document that mixes text pages with scanned pages keeps reading to its last page. The tail after a scanned page now reaches the reading queue, and the queue grows while the voice is still speaking, so playback carries on into those sentences. The text before a scanned page is shown as soon as it is read, without waiting for the scan behind it to be recognised. Before this, the text after a scanned page only arrived once the reader had reached the end of what it already had and stopped, so a mixed document needed Play pressed a second time.
- Tests: a three-page fixture, a text page, a scanned page with no text layer, and a text page again, played on the built package with a Piper voice and Play pressed before the last page's text had arrived. The page grew from 21 to 27 sentences while it was speaking and the run carried on to the last sentence without a second press: 49 audio starts, no restart, every page's text spoken once and in page order, and the final list identical to a fully settled load of the same file. The 1.0.55 build behaves the same way on that fixture; this build, before this change, stopped at sentence 22 of 27 and went idle with the last six sentences unspoken. The all-text 194-page timing is unchanged by the change, 2,408 ms against 2,346 ms, and the four documents keep their exact lists.
- Tests: RFC 9110, 194 pages as the reader sees them, same session: open 2,484 ms against 64,862 ms before, first text on screen 1,481 ms, and 3,027 sentences on both sides with the lists equal. Four other documents keep their exact lists too, 302, 354, 1,049 and 104 sentences. Repo end-to-end suite passes, its long-document case 140 ms against 160 to 219 ms. Firefox ESR plays the twelve-page RFC sample with first audio at 5,646 ms and no page errors. Unit suite 178/178.
- Limit: 39 sentences of the 194-page RFC still carry header or footer text, on pages where the header or footer is extracted on the same line as body text and cannot be separated without looking inside the line. The Unicode chapter keeps one running head on its last page, which is laid out differently from the others. The faster open is also not the fastest one that was built: a variant that showed the first pages while the rest was still being extracted reached first text at 1,151 ms, but its sentence boundaries differed from the whole-document text in 145 places on the 194-page file, so it was left out until it can be made exact. What shipped is the batching fix alone, which changes no text.

## 1.0.55 (2026-12-20) - A scan can be read while it is recognised, and a slow first byte is not a stall

- Reader: a scanned PDF now shows its text page by page instead of all at once when every page has been recognised. Play works from the first pages, and the rest arrives while they are being read: new sentences are added to the end of the page and to the end of the reading queue, so playback carries on into them instead of stopping or starting again. Before, a scan showed nothing at all until the whole document had been recognised, which on a long document is the whole wait.
- Reader: the progress line names the page being recognised, so the text on screen is not taken for the whole document. When reading began before recognition finished, the status line says how many sentences are there so far.
- Tests: unit suite 170/170 on the final tree. Built package, headless Chromium, an 8-page scanned fixture, one harness and one session for both builds: first text at 2,481 ms with 7 sentences, against 10,788 ms with all 60 on 1.0.54, about 4.3 times sooner. With a Piper voice selected and Play pressed as soon as the first text appeared: first audio at 8,689 ms while the progress line still said "Recognising text on page 4 of 8"; the page grew from 7 to 60 sentences while it was speaking; audio starts continued after recognition finished, 3 at 19,581 ms when the line changed to "Loaded ... 60 sentences", 4 at 21,598 ms and 8 at 29,669 ms, and the line advanced to "Sentence 4 of 60 - speaking" without restarting.
- Voice download: the wait for a first byte is no longer counted as a stalled transfer. A download now runs three windows instead of one: 120 seconds to get a connection and its first byte (DNS, TLS, a redirect and a slow server's think time all happen there), 30 seconds with no data once bytes are moving, and 120 seconds while a downloaded file is being checked. Before, the same 30 seconds covered the wait for the first byte, so a slow but perfectly good connection could be aborted before anything arrived. The message names the phase it was actually in: "the connection did not answer for 120 seconds" for a connection that never answers, "the connection stalled: no data for 30 seconds" for a transfer that stops, and "checking the downloaded file did not finish within 120 seconds" for a checksum that does not finish. Before, a checksum that did not finish was reported as no data arriving, which blamed the connection for something that is not the connection.
- Voice download: the small .onnx.json now reports the checking phase as well, so its checksum runs under the same 120 second window as the model's instead of being counted as network time.
- Tests: unit suite 170/170 on the final tree. First byte, paired in one session against a local server standing in for the voice host, with the model's headers held back 35 seconds and then served normally: the shipped 1.0.54 package aborted at 30,625 ms with "the connection stalled and no data arrived for 30 seconds", nothing stored; this build stored both files at exactly their pinned sizes, 63,221,984 and 6,295 bytes, with no error. Message by phase, on the built package, driving the real download state machine with a worker that reports a phase and then goes silent, with its timers scaled 1:100 so one run can observe all three: a connection that never answers rejects with "the connection did not answer for 120 seconds", a transfer that stops after bytes moved with "the connection stalled: no data for 30 seconds", and a checksum that does not finish with "checking the downloaded file did not finish within 120 seconds". The real 120 and 30 second durations are the constants in the code and were not timed end to end; what the scaled run proves is which message each phase produces.
- Limit: the first-text figures are a paired comparison against the shipped 1.0.54 package, measured in the same session because absolute timings move with machine load. The audio-during-recognition figures are measured on the new build only: the 1.0.54 side of that run did not produce a playback measurement, so nothing here claims a paired comparison for playback. One 8-page fixture, one machine, headless Chromium, no physical phone check.

## 1.0.54 (2026-12-20) - A voice download that stops receiving data gives up instead of hanging

- Reader: a voice download from the voice list now gives up after 30 seconds with no data. It stops the download, removes anything it had written, says the connection stalled and leaves the download arrow there for a retry. Before, a connection that stopped mid-file froze the progress ring at whatever percentage it had reached, with Cancel as the only way out and no way to tell whether waiting would help. A download that is slow but still receiving data is not affected: every progress report restarts the 30 second count. Checking a file that has arrived gets its own longer window, because no network traffic is expected then. The reader's own Download now button already behaved this way and is unchanged.
- Tests: unit suite 170/170 on the final tree. Against a local server standing in for the voice host: a request that sends headers and 300 KB and then nothing aborted at 30,664 ms with the message above, left no files in browser storage and put all four download arrows back; a request trickled slowly showed progress climbing 0 to 6 percent over 80 seconds with no abort; a normal request stored both files at exactly their pinned sizes, 63,221,984 and 6,295 bytes. A real download from huggingface.co on the built package, with no proxy: both files stored at the same sizes, their sha256 matching the pinned values, the voice selected and speaking.
- Limit: the stall cases used a local server in place of huggingface.co; the real download was one voice on one connection, Chromium only. The 30 second figure was measured, not tuned.

## 1.0.53 (2026-12-16) - Long sentences are cut into shorter pieces at legal boundaries

- Reader: the reader now cuts text into pieces of at most 45 characters before synthesis. A cut never ends a piece on a determiner, preposition, auxiliary, title or possessive: inside the window the splitter prefers a punctuation boundary, then a conjunction or subordinator, then the last space that leaves a legal ending. The previous rule, which started splitting only above 75 characters and only cut pieces longer than 60, is gone.
- Tests: unit suite 170/170 on the final tree. Playback measured on the built package in Firefox ESR with a null audio sink, on two fixtures, four alternating runs per arm. On a document with one very long sentence the worst pause falls from about 2.8 s to about 1.7 s and total silence by about a quarter, 3,954 ms to 3,037 ms. On ordinary prose the pauses are unchanged: mean worst stop 1,207 ms before and 1,281 ms after, mean total silence 3,748 ms and 3,802 ms, inside the run-to-run spread. Cuts that end a piece on a function word go from 2 to 0 on the prose and from 6 to 0 on the document, and the longest piece goes from 78 to 44 characters. The reader makes more pieces, 32 to 45 on the prose and 30 to 34 on the document, every one of them at a legal boundary.
- Limit: one four-core machine, headless Firefox, audio counted by tapping the source node rather than heard. Absolute timings move with machine load, so the figures above come from alternating runs of the same build.

## 1.0.52 (2026-12-15) - The voice engine's thread count asks for what the page actually has

- Reader: the Piper worker no longer decides the engine's thread count from cross-origin isolation. It asks for one thread when the page has no SharedArrayBuffer and for up to four, capped by cores, when it has one: `typeof SharedArrayBuffer === "undefined" ? 1 : Math.min(4, (navigator.hardwareConcurrency || 2))`. Firefox gives an extension page no cross-origin isolation, so there is no SharedArrayBuffer and the engine runs one thread there whatever the line asks for. Chrome does give an extension page both: measured on the reader page in Chrome for Testing 159, crossOriginIsolated is true and typeof SharedArrayBuffer is "function", so Chrome asks for up to four threads, capped by cores, exactly as it did before. The setting now names the thing the thread count actually gates on. The old line tested cross-origin isolation, and the comment beside it said an extension page is not cross-origin isolated in Firefox or in Chrome and that neither browser gives it shared memory; that was wrong about Chrome, and both the line and its comment are gone from the source file. The same rule is set the same way in the bundle source the package is built from (third-party/SOURCE/piper-bundle-build/v2/went.js), and each file's comment names the other, so a rebuild cannot drift from the shipped file.
- Tests: unit suite 170/170. Firefox ESR 153.9.0 on a four-core cloud runner, built package, one 20-sentence document played from start to finish, run twice on the same build: 20 of 20 sentences started and 20 ended in both runs, finishing on "Sentence 20 of 20 - idle" with no errors. First audio 2,081 ms and 3,147 ms; total silence between sentences 3,829 ms and 6,029 ms; longest single pause 3,169 ms and 4,708 ms. In both runs the long gap is the first one, between sentence 1 and sentence 2 while the voice is still loading ahead, and every gap after it is under 130 ms. The spread between the two runs is runner load on the same machine, not a code difference. Stop while the next sentence was still being synthesised (progress at "Sentence 5 of 20 - speaking"): 0 new starts and 0 audio after Stop, the one worker was terminated with none left alive, no rejected jobs, and Play afterwards started again from sentence 2 with audio. The Chrome figure in the entry above is a capability measurement on the reader page in Chrome for Testing 159, not a playback run.
- Limit: one four-core cloud runner, one document, headless Firefox with a null audio sink; audio is counted by tapping the source node, not heard. The end-to-end run's wall clock was not recorded correctly (that mode mixed two clocks), so no wall time is quoted. Absolute timings move with runner load: the two figures above are the same build measured twice. Chrome was used for the capability measurement only.

## 1.0.51 (2026-12-12) - A paused hidden tab gives its voice model back

- Reader: a tab that is paused and hidden for more than 300 seconds now releases the Piper voice model instead of holding it. That returns the memory a resident model takes (roughly 200 to 400 MB) and costs about 2.4 seconds when you come back and press Play, because the sentence restarts from its beginning on a fresh worker. A tab that is playing, or paused and still visible, keeps its model exactly as before: only a tab that is paused and stays hidden past 300 seconds is affected.
- Reader: the release is a clean stop. The paused sentence is stopped and cleared the same way Stop does it, so Play after a release restarts the sentence instead of doing nothing, and no half-open audio source is left behind.
- Reader: a context promise rejected by a release no longer surfaces as an unhandled "AudioContext is closed" error.

- Tests: unit suite 170/170. Firefox ESR, one core, drop window shortened to 2 s for the drill: paused and hidden past the window, the worker was terminated (created 1, terminated 1), and Play after returning produced audio at 2,363 / 2,399 / 2,469 ms across three cycles, flat, with exactly one worker alive at each point and the reader advancing to the next sentence. Pausing at 120, 250 and 400 ms after Play all resumed with audio and no error. A second, independent harness on the same file passed the decode-instant, rapid pause/resume and synthesis-in-flight cases with zero unhandled rejections across eight cycles.
- Limit: the drills ran with the drop window at 2 seconds; the shipping 300-second window itself was not timed end to end. One core, Firefox only, no physical phone check.

## 1.0.50 (2026-12-11) - Piper voice preloaded, download failures say why

- Reader: the selected Piper voice starts downloading as soon as a reader page opens, in every open reader tab, instead of only when Play is pressed. The note under the player shows the progress; Play starts as soon as the file is there and verified.
- Reader: when a voice download fails, the note now names the real cause - the HTTP status, an incomplete transfer, or a checksum mismatch - and the status line keeps that cause ("Piper stopped: ... Pick a voice to continue.") until another voice is picked. Before, the note showed a generic failure and the status line could be overwritten by an unrelated error.
- Voice source: the alternate copy of the LJSpeech voice is pinned to the commit that added it instead of to the branch name, so the URL keeps serving the same file.

- Tests: unit suite 170/170 on the final tree. Download test on the built package with an empty voice store (Firefox ESR): the pinned alternate URL served 38,911,108 bytes, sha256 53dd5f3e, first audio 2,460 ms; with that source made unavailable, the Hugging Face copy served 114,199,011 bytes, sha256 5d4f08ba, first audio 3,347 ms, audio confirmed in the page rather than only a successful response. Failure drill with a truncated model served under its full length: the note said the checksum did not match, nothing was stored, no audio was produced, and the reader stayed usable.
- Limit: the failure drill used a local server in place of Hugging Face; a real network drop mid-download was not tested. No physical phone check.

## 1.0.28 (2026-11-26) - Firefox local-file message

- Fix: in Firefox, the popup on a local file:// tab no longer suggests the Chromium "Allow access to file URLs" setting. It says: "This page can't read local files in Firefox. Open the file in the PDF / text reader above instead." Chromium and Brave keep the file-access message. Both now point to the reader button above the message (it said "below").
- Tests: firefox-msgflow with MSGFLOW_FILE opens a real file:// tab through WebDriver and clicks the real popup button; PASS on Firefox 153.8 ESR and 140.8 ESR.
- Test environment correction: test/firefox-msgflow.js used the system Firefox ESR 140.8 until this version; it now defaults to the 153.8 ESR binary (like the other Firefox tests). Earlier CHANGELOG lines that say the message-flow suite passed on "ESR 153.8" refer to runs whose binary was not recorded and may have been 140.8. Real versions: ~/browsers firefox-esr 153.8.0esr, system firefox-esr 140.8.0esr.
- Limit: local file tabs in Firefox remain unsupported (the extension cannot inject into them on 153.8).

## 1.0.27 (2026-11-26) - Closed details are not read

- Text inside a closed expandable section (the HTML details element) is no longer read: only its summary line is read until the section is opened. This applies to web pages and to uploaded HTML files. An open section is read in full. Text scrolled out of view is still read. User-approved ("reading only what is shown").
- Tests: new test/details-upload-e2e.js, adversarial extract cases for closed, nested and open details (Chromium and Firefox).

## 1.0.26 (2026-11-26) - Collapsible player

- The whole player box can be collapsed with an arrow at the end of the transport row (up when expanded, down when collapsed). Collapsed shows only Back, Play, Pause, Forward and the arrow. Playback and Settings state are kept. The collapsed state is per view and is not saved.
- Fix: the Cancel text recognition button no longer stays visible after a scan load is replaced by another file. It shows only during scan recognition.
- Tests: collapse-player-e2e (Chromium 1280/390/320, mock speech), cancel-load-e2e.

## 1.0.25 (2026-11-26) - Slim upload strip

- Reader: the file box is now a slim one-line strip directly under the title (about 35px on desktop, 32px at 320 and 390px), with the explanation text below it. At 480px and narrower the label shortens to "Drop a file here". Choosing a file or dropping one works as before; a very long file name keeps the strip on one line and the Choose File button visible. The status line under the player shows a shortened name (about 20 characters, middle cut, extension kept) so the sticky player no longer grows to about 8 lines with a 100-character name; the full name is in the status tooltip and the file chooser.
- Tests: new upload-strip test (mock speech, 1280/390/320px, Settings open and closed): strip height at most 40px before and after loading, no horizontal overflow, compact status (at most 4 lines at 320px) with the full name in the tooltip, sticky player at most 40% (46% with Settings open) of the viewport, active sentence clear of the player. Scroll-sticky, read-from-here and Firefox layout tests pass.
- Limits: mock speech only, no audible-voice check, no physical phone check, Firefox native toolbar click not tested. At 320px the browser's own "No file chosen" text shortens to the end of the name; Choose File stays visible.

## 1.0.24 (2026-11-26) - Adversarial QA fixes

- Web pages: text drawn as a fallback inside canvas, object, embed, video and audio elements is no longer read; the visible text around them still is.
- Uploaded HTML files: the summary line of a details block is read as its own sentence instead of running into the text after it.
- Pages and files: control characters and the broken-text replacement character are removed before reading, so damaged or binary-looking text no longer produces stray sounds. Arabic marks, combining accents, emoji sequences, zero-width joiners and tabs/newlines are kept.
- Website bar: when switching language falls back to an online voice, the privacy notice is now shown before the first sentence is spoken with that voice (before, it appeared just after).
- Tests: new adversarial structure test (24 cases: nested boxes up to 400 deep, mixed layouts, malformed markup, a 2000-paragraph page, media fallbacks, details) in Chromium and Firefox (inert extraction, no audio); website bar test adds a nested-box page, rapid language/pause toggling and a notice-before-speech check for the online voice (mock speech); tab selection in two tests now picks the exact page. Unit tests 104.
- Known issue, unchanged: the body of a closed details block is still read, in pages and in uploaded files. Text positioned off-screen is also read (screen-reader-only pattern).
- Limits: mock speech only, no audible-voice check, no physical phone check, Firefox native toolbar click not tested.

## 1.0.23 (2026-11-26) - Responsive reader, website language selector

- Reader (PDF/text): cleaner layout with a sticky player, progress bar, A- / A+ text size (per view, not saved), automatic dark mode, higher text contrast, and an icon-only transport row on narrow screens (Settings toggle moves to the status row). Active sentence scrolls into view below the sticky bar.
- Popup: sectioned layout. The language default is English (United States); "Detect from the text" is still available.
- Web pages: the floating bar now has a visible language selector (English, Arabic Morocco, French). English is the default for reading from the toolbar and for right-click "Read from here". Switching language continues from the current sentence.
- Online voices: when you pick a language on the bar and the browser lists only online voices for it (Firefox reports all its speech voices as online), the first voice of that exact language is used and a notice says spoken text is sent to the browser's or system's voice provider. A voice of another language is never used; if no voice of that language exists the change is refused with a notice. No new permissions.
- The bar fits phone-width screens (wraps, 8px margin) and the page gets temporary bottom padding while it is shown, removed on Stop.
- Tests: new layout, scroll-sticky and website-bar tests (Chromium, mock speech) and Firefox layout and website-bar tests (real espeak-ng, dispatch assertions only). PDF robustness tests now use genuine invalid, blank, encrypted and truncated fixtures and fail if a fixture is missing.
- Limits: no audible-voice check and no physical phone check; Firefox headless cannot go below 500px wide (390/320px checked in Chromium only); Firefox native toolbar click not tested; website auto-follow scrolling not included; Arabic (Morocco) has no matching voice in the test Firefox.

## 1.0.22 (2026-11-26) - Page-reading fixes, right-click highlight

- Web pages: text directly inside div, section and table cells is read, once and
  in page order, also on pages with paragraphs. Without an article container the
  page is read block by block, skipping nav, sidebars and footers. Hidden text is
  not read, including on a page that has only hidden text.
- Class filter matches whole class tokens, not parts of words. If class filtering
  would remove most of a page with no article/main, it is turned off for that
  read. Uploaded HTML files drop class-marked boilerplate outside a real
  article/main (a block with 60% or more of the text is never dropped).
- A header inside an article (title, byline) and figure captions are read; site
  headers, navigation and share bars are still skipped.
- Open shadow roots (web components) are read only when the normal page has under
  200 characters of text, in page order. No highlight on that text.
- Right-click inside an embedded frame reads nothing and shows a note.
- Reader: after a right-click start, the highlight begins at the clicked word.
- Tests: div-text, shadow-dom, shadow-speech (mock speech), frameset, file:// and
  clear-data tests are new; e2e tests are standalone scripts (node test/<name>.js).
- Limits: Firefox local file tabs unsupported; native menu click not tested;
  OCR accuracy on synthetic degraded scans CER 16.75% / WER 47.59% (no real-scan
  data); the intermittent Firefox rejection on scan cancel is mitigated, not fixed.

## 1.0.21 (2026-11-26) - Right-click "Read from here"

- Right-click a word and choose "Read from here (ReadAloud)": reading starts at
  that word and continues to the end of the page text. A click inside a word
  starts at that word's first letter. Selection is ignored for this action and
  the saved resume position is skipped.
- Web pages: reads the article text of the page from the clicked word on. A click
  outside it (menus, sidebars), text drawn on a canvas, other sites' frames and
  the browser's built-in PDF viewer are not read; the page shows a short note
  instead of starting somewhere else. If the clicked text has changed or no
  right-click was recorded, nothing is read and the page says so.
- Reader page (PDF, HTML and text files): right-click a word in the text to start
  at that word and read to the last sentence. A normal click on a sentence still
  starts it whole.
- New permissions: contextMenus (the menu item) and access to all websites
  (top frame only) for a small script that remembers the position of the last
  right-click. It reads no page text, stores nothing and sends nothing.
- Language for this action is detected from the text (same detector as before).
- Checked: real right-click and the menu handler's entry point (not a physical
  menu click) in Chromium, Brave and Firefox ESR 153.8; reader page in all three.

## 1.0.20 (2026-11-25) - Language control in the toolbar popup

- The popup now has a Language control (Detect from the text, English (United
  States), Arabic (Morocco), French (France)) used by "Read this page" and "Read
  selected text". With "Detect from the text" the language comes from the text
  being read (same detector as the reader; Arabic needs a majority of Arabic
  letters), at the moment reading starts, never during speech. A language chosen
  by hand is always used. Voices match the region exactly; with no matching voice
  nothing is read, no other voice is used, and the popup names the language and
  lists the installed voice languages. A voice picked in the reader is used only
  if it speaks the language being read. The choice is not stored. Callers that
  send no language keep English (United States).
- Checked with message-protocol tests in Chromium and Brave and the real popup
  (in an iframe, not a physical toolbar click) in Firefox ESR 153.8.

## 1.0.19 (2026-11-25) - Repeated sentences fix, detected document language, French recognition

- Reported problem: sentences repeated during playback of an uploaded PDF.
  Cause: the reader refreshes the voice list while a file loads and whenever the
  browser reports a changed list, and each refresh re-applied the same voice,
  which restarted the sentence being read. Unchanged voice, speed and pitch now
  do nothing; a real change still applies. Checked with a playback-queue test
  (utterances equal sentences) in Chromium, Brave and Firefox. Before the fix:
  61 utterances for 60 sentences (Chromium), 10 for 5 (Firefox).
- Language control now offers English (United States), English (all regions),
  Arabic (Morocco) and French (France). Voices match the region exactly: a voice
  tagged only "fr" or "ar-SA" is not used for French (France) or Arabic
  (Morocco). With no matching voice the page says so, lists the installed voice
  languages, pauses, and uses no other voice.
- When a file is loaded (text, HTML, PDF, or recognised text of a scan) the
  language is chosen from its text: English, Arabic (needs a majority of Arabic
  letters) or French. It happens only at load, never during speech, and never
  replaces a language the user picked by hand. A note names the detected
  language. The toolbar popup (page and selected-text reading) has no language
  control yet and keeps English (United States) or the voice picked in the reader.
- Scanned-page recognition adds French data (packaged locally, no network).
  Synthetic degraded English benchmark: error rates unchanged (CER 16.75% vs
  17.40%), recognition about 19% slower (26.6 s vs 22.3 s, same session).

## 1.0.18 (2026-11-25) - Language control, online voices, recognition engine shutdown timing

- Reported problem: an English file was read with a French accent. Cause: the
  voice was the first installed local voice, whatever its language, and the
  utterance language was never set. Fix: the reader has a Language control next
  to Stop. English (United States) is the default; "English (all regions)" is
  the other choice; Arabic and French are listed as coming later. The voice
  list shows only voices of the chosen language. The program never picks a
  language from the document and never falls back to a voice of another
  language. With no voice for the chosen language, playback pauses with a
  message. The language choice is not stored.
- Online voices are listed automatically with local ones, labelled "online".
  The Allow/Disallow online voices buttons are removed. Selecting an online
  voice shows that spoken text is sent to the browser or system voice provider.
  The default pick is the first local voice in the language. If only online
  voices exist and the user has not chosen one, none is selected: the list shows
  "Choose a voice", Play (and page reading from the popup) is blocked with an
  explanation until the user picks one. A voice the user picked is kept.
- Connection loss: with an online voice in use, reading pauses and the page
  says so; on reconnect the voice list is refreshed (now, +1 s, +3 s) and
  nothing is restarted or switched. A chosen online voice missing from the
  list is not replaced: the list shows "Selected voice unavailable" and Play is
  blocked until it returns or another voice is chosen. A voice error keeps the
  position. Limits: the browser and OS decide which voices exist and how an
  online voice fails offline; the page cannot see the provider.
- Page reading from the popup: uses the voice picked in the reader, else
  English (United States) only; clear messages when none is available.
- Tests: voice-choice unit tests rewritten (8 cases, 99 total pass);
  test/voices-reconnect-chromium.js (simulated voices, real offline emulation);
  Firefox e2e checks the language list and real playback; popup flow test
  updated (stand-in voices, adapted transport).

- Cancel or a newer file now ends the scanned-page recognition engine 250 ms
  later instead of in the same instant, and the interface does not wait for it.
  Cost: a cancelled engine stays alive about 250 ms after Cancel (no new
  recognition starts in that time; one already running may finish).
- If Cancel or a newer file arrives while the engine is still starting, the
  engine is discarded when it finishes starting. Before, it stayed alive until
  the next load (found by code reading, then covered by test).
- Why: in a direct test in Firefox ESR 153.8, ending the engine in the first
  milliseconds of a recognition gave the unhandled rejection in 8 of 8
  attempts; 20 ms or later 0 of 2; after a 250 ms delay 0 of 6.
- Status: this is a mitigation. Absence of the console rejection in later runs
  is not proof the race is eliminated. See PROJECT_STATUS for run counts.
- New test: test/ff-cancel-resources.js (engine create/end/recognise counters).

## 1.0.17 (2026-11-25) - Scanned-page sentence boundaries; cancel guard

- On a scanned page, an Arabic line without final punctuation followed by an
  English line (or the reverse) is now two sentences instead of one. Lines
  with punctuation, wrapped lines in one script and mixed-script lines are
  unchanged.
- Scanned-page recognition checks for Cancel or a newer file before each of its
  internal recognition steps, and a superseded load no longer shuts down the
  recognition engine that a newer load is using.
- Known open issue: in Firefox ESR 153.8, cancel and replacement races on
  scanned files sometimes log one unhandled promise rejection from the bundled
  recognition engine ("postMessage ... is null") to the page console. It also
  occurs in v1.0.15. All functional checks still pass in those runs. Source
  located inside the engine's job chain; not fixed. Chromium and Brave: none seen.
- New tests: test/firefox-robustness.js (Firefox, document-state checks),
  test/firefox-ocr-measure.js, test/stress-scans-e2e.js.

## 1.0.16 (2026-11-25) - Scanned-page layout: columns and sideways pages

- Scanned pages with two or more text columns are now recognised column by
  column, so lines of neighbouring columns are no longer read across. Right to
  left pages read their columns from the right. Pages whose layout is unclear
  (for example a heading spanning the columns) are read as before.
- A page scanned sideways or upside down is detected when its recognised text
  does not look like words; the other orientations are tried and one is kept
  only if clearly more word-like. Normal pages are not retried.
- New test/stress-scans-e2e.js with a SYNTHETIC fixture (generated images, not
  real scans). Known limits: an Arabic line without final punctuation can merge
  with the next English line into one sentence, and the recognition engine can
  misread single letters (for example a hamza).

## 1.0.15 (2026-11-25) - Sentence splitting fixes (Arabic titles, lowercase continuations)

- Arabic titles "د." and "أ.د." no longer end a sentence when an Arabic name
  follows them.
- The fallback splitter (used only when Intl.Segmenter is missing) no longer
  splits before a lowercase letter. "fig" was added to the protected French
  abbreviations.
- test/segmenter.test.js now has 49 tests (synthetic corpus, Segmenter and
  fallback); the five-file npm test total is 98 of 98. Known ambiguous cases left alone: "etc." before a capital letter
  and "av. J.-C." before a capitalised word.

## 1.0.14 (2026-11-25) - Sentence splitting with Intl.Segmenter; PDF memory release

- Sentence splitting now uses Intl.Segmenter (sentence granularity) when the
  browser has it, with the locale chosen per paragraph in the order Arabic,
  French, English. Common English and French abbreviations, decimals and name
  initials are still protected, a lone closing quote or guillemet stays with
  its sentence, and paragraph breaks stay hard boundaries. Without
  Intl.Segmenter the previous regex splitter runs with the same protections.
  Both page reading and the reader use it.
- PDF documents are now released after text extraction (the parsed document
  was never destroyed before). Brave 1.78.102, 5 repeated loads of an 8-page
  synthetic scan: whole-browser memory after each load rose 1117, 1146, 1177,
  1212, 1216 MB before the change and stayed 1080, 1078, 1089, 1101, 1080 MB
  after it (one run each; Chromium swings by 100+ MB between loads, so no
  change is claimed there).
- Tests: unit suites now five files, 60 tests (new test/segmenter.test.js runs
  French, Arabic and mixed fixtures on both the Segmenter and fallback paths);
  in-browser English/French/Arabic splitting checks on Chromium, Brave and
  Firefox ESR; all earlier e2e suites re-run on the final code.

## 1.0.13 (2026-11-25) - Local text recognition (OCR) for scanned PDFs

- PDF pages that have no text layer are now recognised on the device, so
  scanned English and Arabic PDFs can be read aloud. Pages that do have a
  text layer keep the existing extraction; a PDF with both kinds of page uses
  each method per page. A "Cancel text recognition" button appears while a
  scanned page is being processed.
- Added packaged files under vendor/tesseract: tesseract.js 5.1.1 and
  tesseract.js-core 5.1.1 (both Apache-2.0) and English + Arabic "best"
  language data, 4.0.0 (@tesseract.js-data, wrapper MIT; models Apache-2.0).
  License files ship with them. Nothing is downloaded at run time and no page
  image or text leaves the device.
- Manifest: added an extension-pages content security policy,
  `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'`. The only
  relaxation is permission to compile the packaged WebAssembly; remote
  scripts are still blocked. Permissions are unchanged (activeTab, scripting,
  storage); no host access.
- Replacing a file (or cancelling) while recognition is running stops the
  recognition and discards its output; the old file can no longer overwrite
  the new one. The recognition worker is shut down after each load, on cancel
  and on error.
- Tests (test/ocr-e2e.js, plus a block in the Firefox ESR e2e): scanned
  English, scanned Arabic, mixed text+scanned PDF, replacement race, cancel
  and cleanup. The Chromium and Brave run also separates packaged-resource
  loads (worker, WASM, English and Arabic data) from external requests: 0
  external requests, with the browser unable to resolve any external host.
  Scanned fixtures are rendered from text, not photographs: results show the
  engine on clean, large type, not accuracy on real scans.

- Added after publication (tests only, runtime files unchanged): Firefox ESR
  now also plays recognised English text to the end through the real speech
  stack; the unmodified-popup message test was re-run on v1.0.13 (Firefox ESR
  153.8 and Developer Edition 162.0b1, PASS); test/ocr-accuracy.js measures
  error rate, time and browser memory on two synthetic 8-page degraded
  fixtures (not real scans). Mild: 5.8% character / 17.5% word error in both
  Chromium and Brave 178; severe: 17.4% / 48.2%. About 2.4-3.9 s per page.
  Browser memory rose about 190-250 MB at peak; it returned to the starting
  level in Chromium but stayed about 170 MB above it in Brave 1.5 s after
  loading finished. Render scale matters (mild fixture: 1.5x 3.2%, 2x 5.8%,
  3x 11.1% character error); it was left at 2x.

## 1.0.12 (2026-11-25) - HTML file upload in the reader

- The reader now opens .html/.htm files. The file is parsed locally with
  DOMParser into an inert document (no script runs, no image, stylesheet,
  frame or other sub-resource is fetched, no markup is inserted into the
  reader); only text is taken. Navigation, headers/footers, forms, hidden
  elements, scripts, styles, SVG and embedded objects are excluded, and the
  main/article region is preferred when present. No new permissions, no
  new dependencies, no network.
- Starting to load any file now drops the previous document first, so Play
  pressed while a new file is still loading can no longer replay the old one.
- `npm test` now runs all four unit suites (49 tests); previously the script
  listed only two files (31 tests).
- Tests: Chromium and Brave e2e and Firefox ESR e2e load a markup fixture
  containing scripts, event handlers, remote image/stylesheet/iframe/object
  references, a meta refresh, hidden text and a javascript: link. Readable-text
  checks and the separate inertness checks (0 requests to a local counting
  server, no script ran, no markup inserted) both pass; Firefox also starts
  real-voice playback of the parsed text.

## 1.0.11 (2026-11-25) - Firefox production message transport fix

- The popup now installs a small message dispatcher from a function-injected
  script before injecting the reader files. Firefox (ESR 153.8 and Developer
  Edition 162.0b1 in the test environment) does not deliver runtime messages
  to listeners registered by file-injected scripts - root cause unknown -
  while function-registered listeners do receive them. The dispatcher
  delegates to the same production handler, is idempotent (repeat clicks and
  reinjection after reload never stack listeners), and the reader's own
  listener defers to it, so every message is handled exactly once on every
  browser. No permission changes.
- The Firefox message-flow suite now drives the REAL popup unmodified (loaded
  in a test iframe, real button clicks) instead of a test-only message
  bridge: gate refusal, read after opt-in, reload + resume at the saved
  sentence, selection-only reading, and the speed slider all pass through the
  unmodified production path on both Firefox ESR 153.8 and Developer Edition
  162.0b1.
- scripts/check-package.sh: automated package-content check (rejects
  developer-only files and unlabeled developer commands in the runtime zip;
  manifest version must match the zip version).

# Changelog

## 1.0.10 (2026-11-25) - Cycle 7: fixes confirmed from the owner's independent audit of v1.0.7
- Reproduced and fixed (B15, medium): after a failed file load (empty/unreadable), the previous document's speech queue stayed alive - Play replayed the old document while the interface said the new file could not be read. Present in v1.0.7 through v1.0.9 (same code path). A failed load now clears the engine queue, rendered text and position key. Regression in the Chromium 160 / Brave 1.78.102 e2e (load PDF, fail a load, Play stays dead).
- Reproduced and fixed (B16, low): the speech watchdog interval was never disarmed on natural completion (only on stop/load/error), leaving an idle timer running. Present in v1.0.7 through v1.0.9. Natural completion now disarms it. Unit-tested with an armed watchdog (49 total).
- Fixed (B17, low): the README shipped in the runtime zip advertised npm test/lint commands that only exist in the full source tree; it now says those apply to the developer archive.
- The audit's other two items are not defects: HTML file upload was never in the requirements (F1-F11 cover web pages, selections, PDF and plain text) and scanned-PDF OCR was an explicitly declared limitation - both are now owner-requested additions, tracked for the next cycles.
- Verified: 49/49 unit; Chromium 160 e2e PASS; Brave 1.78.102 e2e PASS; Firefox ESR 153.8 e2e PASS (real audio); Firefox message-flow suite PASS on ESR 153.8 and Developer Edition 162.0b1.

## 1.0.9 (2026-11-25) - Cycle 6: protocol coverage + sentence-splitting fixes
- Coverage: the Firefox message-flow suite now also exercises READ_SELECTION (clean refusal with no selection; reads only the selected text - 1 of 5 page sentences) and SET_RATE (acknowledged; audible effect needs real speech, unavailable on web pages here), over the adapted transport on both Firefox ESR 153.8 and Developer Edition 162.0b1. All prior assertions unchanged.
- Fixed (B13): sentence splitting missed the boundary when a closing quote followed the period - "He said 'Stop.' She left." stayed one sentence. Splits now happen after sentence punctuation plus closing quotes. Parentheses are deliberately excluded: a period inside parens is usually mid-sentence.
- Fixed (B14): initials in names split wrongly - "He met J. R. Tolkien." became three sentences. A standalone capital + period before another capital is now protected. 3 new unit tests (48 total).
- Verified: 48/48 unit; Chromium 160 e2e PASS; Brave 1.78.102 e2e PASS; Firefox ESR 153.8 e2e PASS (real audio); Firefox message-flow suite PASS on ESR 153.8 and Developer Edition 162.0b1. All classification wording from 1.0.7/1.0.8 stands.

## 1.0.8 (2026-11-25) - Cycle 4: defect fixes from a full autonomous code review
- Fixed (B9): Space on a focused reader sentence sought AND immediately paused - the sentence's keydown handler and the page-level shortcut handler both acted on the same event (Enter was fine; the B8 test only covered Enter). The page-level handler now skips already-handled events. Regression asserted in the Chromium 160 / Brave 1.78.102 e2e (synchronous dispatch check) and in the Firefox ESR 153.8 e2e with real audio ("Sentence 3 of 5 - speaking").
- Fixed (B10): choosing "Browser default" after picking a voice did not persist - a null voiceURI was silently ignored, so the saved voice returned on reload. Settings saves now apply keys that are present (explicit clears included) and leave absent keys untouched, so popup rate-only saves still never wipe the voice or the opt-in. 3 new unit tests (45 total).
- Added (B11): the online-voice opt-in is now revocable - "Disallow online voices" appears while it is active; revoking hides online voices, clears a saved online voice, stops playback when no local fallback exists, re-blocks behind the same gate, and persists. Runtime-verified in the Firefox e2e: blocked -> opted in -> revoked -> blocked again -> re-opted in, real audio after.
- Fixed (B12): web-page reading no longer blips sentence 1 before jumping to a saved resume position; the position is looked up before playback starts.
- Second-engine checks from this cycle: the Firefox message-flow suite passes on both Firefox ESR 153.8 and Firefox Developer Edition 162.0b1, and the message-delivery failure (tabs.sendMessage to executeScript-injected listeners) reproduces identically on both - so this is a genuine transport compatibility risk, not attributable to this sandbox alone and not an ESR quirk. Whether the unmodified toolbar-button-to-page flow works on a desktop Firefox installation remains an open, unresolved check. Attempted real system speech for Chromium/Brave via speech-dispatcher (headless, headful/Xvfb, --enable-speech-dispatcher): 0 voices in every mode, so the simulated-callback qualification on B3 stands.
- Verified: 45/45 unit; Chromium 160 e2e PASS; Brave 1.78.102 e2e PASS (incl. B3 web-resume wiring with simulated speech callbacks over the unmodified transport); Firefox ESR 153.8 e2e PASS (real audio 5/5, revoke flow, Space regression, resume); Firefox message-flow suite PASS on ESR 153.8 and Developer Edition 162.0b1 (adapted transport - classifications from 1.0.7 unchanged).

## 1.0.7 (2026-11-25) - Cycle 3 part 5: Firefox popup path fix + opt-in status fix
- Fixed a real Firefox correctness bug in page reading: Firefox resolves scripting.executeScript file paths relative to the calling page, so the popup's relative injection paths failed there; paths are now root-absolute ("/shared/store.js" etc.) in popup/popup.js and the tests. Chromium-family behavior unchanged (re-verified after the change).
- Fixed a stale status: after "Allow online voices", the reader's paused-playback explanation (which points at the now-gone Allow button) is cleared. Regression asserted in the Firefox e2e: the blocked explanation must be gone right after opt-in.
- content/read-page.js: the message switch is now a named handler, also exposed as window.__readAloudMessage (invisible to pages, like the existing extraction hook). No behavior change.
- New Firefox message-flow test (test/firefox-msgflow.js): exercises the production message protocol and handlers (exact inject-file list, READ_PAGE / STATE / STOP) against a real localhost page in Firefox ESR 153.8. Verified: the voice gate blocks without opt-in ({ok:false, reason no-local-voice, onlineCount 2} against a controlled all-remote voice list, because this environment exposes 0 voices to web-page contexts), reading starts after opt-in (5 sentences), STATE reports speaking 1/5, STOP works, the web position save/load round-trips under the origin+path key (no query string), and a seeded-position reload/resume check: with a saved position seeded at sentence 3, a real page reload + re-injection, READ_PAGE resumes at that sentence. This is seeded-position coverage over the adapted transport; the full live-reading save/reload/resume loop (positions advanced by real speech events during reading) remains uncovered in this environment.
- Classification: this is production-handler/protocol coverage with an ADAPTED TRANSPORT, not end-to-end popup-flow verification. In this test environment Firefox does not deliver tabs.sendMessage to listeners registered by scripting.executeScript-injected scripts (7 routes tested: files, func, manifest-declared, eval async/sync, dynamic import; declared and direct-func listeners receive messages, async sendResponse works, injected-script listeners never do), so the harness substitutes that delivery hop with a func-registered dispatcher into the production handler. Cross-checked 2026-11-25 on a second engine generation: the same failure reproduces on Firefox Developer Edition 162.0b1 (files-injected listener probe hung; func and manifest-declared probes answered; the full adapted-transport suite passed there too), so this is not an ESR-153.8-specific quirk. With two engine generations failing identically, this is a genuine transport compatibility risk, not attributable to this sandbox alone; whether the unmodified toolbar-button-to-page flow works on a desktop Firefox installation is unresolved (the same flow passes unmodified in the Chromium 160 and Brave 1.78.102 e2e).
- Web-resume coverage added (test-only changes: e2e scenario B3 + timed mode in the mock-speech fixture): on Chromium 160 and Brave 1.78.102 the production save/reload/resume wiring is exercised over the UNMODIFIED popup transport - reading stops mid-page with a real saved position under the origin+path key (sentence 6 of 8), the page is really reloaded, and READ_PAGE resumes at the saved sentence. Qualification: positions were advanced by simulated speech callbacks (the mock-speech fixture), not audible speech - this is wiring coverage, not proof of real speech-event delivery. On Firefox, web resume is covered by the seeded-position reload check over the adapted transport (web contexts see 0 voices there).
- Verified: 42 unit tests; Chromium 160 e2e; Brave 1.78.102 e2e; Firefox ESR 153.8 e2e (incl. the new opt-in regression); Firefox message-flow suite PASS on both Firefox ESR 153.8 and Firefox Developer Edition 162.0b1.
- Validation note (2026-11-25, no code change): attempted to replace the Chromium/Brave simulated speech callbacks with real system speech - both binaries link libspeechd, but neither Chromium 160 nor Brave 1.78.102 enumerates any voice in this environment (headless, headful under Xvfb, and with --enable-speech-dispatcher, against a running speech-dispatcher + espeak-ng stack that Firefox uses successfully). The simulated-callback qualification on the B3 web-resume result therefore stands unchanged; audible speech-event delivery on Chromium/Brave remains a real-device check.

## 1.0.6 (2026-11-25) - Cycle 3 part 4: local storage + voice privacy
- Reading progress and settings, on this device only (user-approved scope): the reader resumes a PDF/text file where you stopped (keyed by file name+size), web-page reading resumes by page origin+path (query strings never stored), and voice/rate/pitch choices persist. Positions store a sentence index only, capped at 50 entries with 90-day expiry; new "Clear saved data" button in the popup wipes settings+positions. No document text is stored; chrome.storage.local only, no sync, nothing leaves the device. Adds the "storage" permission (local).
- Voice privacy: local-only is the enforced default, not a preference. The voice list labels every voice local/online; online voices are hidden until a deliberate "Allow online voices" choice, and without it playback pauses with an explanation instead of silently using a remote voice. The opt-in shows the disclosure that spoken text is sent to the voice provider. The ambiguous "browser default" entry is only offered after opting in, and a saved online voice can never bypass the gate. No remote speech services were added: the extension only ever uses the browser's own speechSynthesis voices.
- Verified: 42 unit tests (storage module, voice-choice gate, extraction, engine); Chromium 160 + Brave 1.78.102 e2e incl. settings persistence across reload and Clear-saved-data; Firefox ESR 153.8 runtime incl. playback blocked without opt-in, disclosed opt-in, full audio playback (5/5 sentences), position resume on re-upload (resumed at sentence 5 of 5), pitch/pause/resume/stop, hyphenation, chunking, content-script extraction.
- Environment note: this test environment's speech stack (espeak-ng via speech-dispatcher) exposes 8611 voices, all marked remote by Firefox (8611 unique names/URIs, verified; environment-specific, not desktop-representative). Chromium/Brave headless expose 0 voices. The local-available path is unit-tested (7 chooseVoice cases); the no-local case is additionally runtime-verified in Firefox.

## 1.0.5 (2026-11-25) - Cycle 3 part 3: discoverability + Firefox coverage
- Reader shows a shortcuts hint line and every control has a descriptive title (Space/arrows/Esc; click a sentence to read from it).
- Test enablement: content/read-page.js message-listener registration guarded + extraction exposed as window.__readAloudExtract (invisible to pages in the isolated content-script world). Real-Firefox content-script extraction now verified: article + complex-page fixtures pass in Firefox ESR 153.8 (extraction only; the message flow stays covered on Chromium/Brave). Web fixtures shared in test/fixtures/pages.js.
- Verified: 27 unit tests, Chromium 160 + Brave 1.78.102 e2e, Firefox ESR 153.8 runtime (reader path + content-script extraction).

## 1.0.4 (2026-11-25) - Cycle 3 part 2: shortcuts + follow-along highlight
- Reader keyboard shortcuts: Space toggles play/pause/resume, Left/Right move a sentence, Escape stops (ignored while a form control has focus). Stop now clears a sticky speech-error message.
- Follow-along highlight on web pages: the block containing the currently spoken sentence is outlined (block-level only, no DOM surgery; cleared on stop/end). Verified visually and in e2e on Chromium 160 + Brave 1.78.102; Firefox ESR 153.8 runtime PASS on the reader path.

## 1.0.3 (2026-11-25) - Cycle 3 part 1: RTL reliability + accessibility
- Reliability: RTL repair made conservative - mixed Latin/visual-Arabic lines are never reordered (pass through with a console.debug note); reversal now works at item level so multi-glyph items and Latin tokens ("PDF.") stay intact. Regression tests at unit and e2e level.
- B8: sentences in the reader are keyboard-operable (focusable, button role, Enter/Space seeks playback); on-page control bar has toolbar role and aria-live progress.
- Benchmark: 15-page/60-sentence PDF extracts and renders in ~150 ms. Verified: 27 unit tests, Chromium 160 + Brave 1.78.102 e2e, Firefox ESR 153.8 runtime. Docs: CYCLE-3-STORAGE-DESIGN (pending approval), RELEASE_PREP.

## 1.0.2 (2026-11-25) - Cycle 2: Extraction quality
- Fixed B6: multi-column PDF pages no longer interleave columns (RAText.splitColumns + per-column line rebuild). Verified on the tested two-column fixture; mixed full-width headings, uneven columns and RTL reading order remain coverage considerations.
- Article extraction upgraded to a Readability-class scorer: link-density penalty, semantic class/id weighting, boilerplate exclusion (nav, sidebar, footer, share/related/promo/comment blocks, hidden content). Blocks join as paragraphs so headlines no longer merge into the first sentence.
- New RAText.fixVisualOrderRtl: repairs visual-order Arabic presentation-form glyphs from browser print-to-PDF text layers (logical order + NFKC standard letters). LTR and already-logical RTL text untouched.
- New fixtures: sample-twocol.pdf (row-major two-column), sample-arabic.pdf (Chromium print-to-PDF), sample-multipage.pdf (15 pages, 60 sentences; generator in test/fixtures/build-fixtures.py). New complex-page e2e scenario proves article extraction with boilerplate excluded. Unit tests 21 -> 26. Verified: Chromium 160 e2e, Brave 1.78.102 e2e, real Firefox ESR runtime re-verification (PDF path, playback, pitch, chunking).


## 1.0.0 (2026-11-25)
First delivered build. Web page + selection reading, PDF/TXT reader with pdf.js v4, full playback controls, Arabic-aware splitting, floating control bar. Verified: 18 unit tests, Chromium/Brave e2e, real Firefox runtime with recorded speech, web-ext lint 0 errors. Known limits documented in REPORT.md.

## 1.0.1 (2026-11-25) - Cycle 1: Reliability
- Fixed B1: pitch slider now works and no longer clears the selected voice (engine.setPitch).
- Fixed B2: overlong sentences (>260 chars) are split into safe utterance chunks with highlight mapping preserved.
- Fixed B3: utterance watchdog restarts dropped utterances (bounded retries, speech-stalled error) and keeps long Chrome utterances alive.
- Fixed B4: popup reflects live playback state when reopened.
- Fixed B5: clear guidance for file:// tabs (file-URL access + built-in reader).
- Fixed B7: inline SVG control icons in reader and on-page control bar.
- Packaging: scripts/build.sh builds a versioned dist zip containing only runtime assets (no tests/docs/fixtures).
- Tests: 21 unit tests (3 new regression tests), Chromium 160 e2e, Brave 1.78.102 e2e, real Firefox ESR runtime with pitch + chunking instrumentation and recorded audio.
- Baseline 1.0.0 is retained as the labeled rollback build.

## Unreleased (audit cycle)
- Added docs/: audit, project status, requirements, architecture, roadmap, testing strategy, bug register, technical debt. No code changes.
