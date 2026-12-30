# Database Logic: Collections vs. Files

DataTex reimagines how LaTeX files are managed using a powerful **Logical Separation** model.

## The Old Way: Physical Files

Traditionally, you might organize your LaTeX projects into folders on your hard drive (e.g., `C:/MyDocs/Calculus`). If you wanted to reuse an exercise in another project, you'd copy the file, leading to duplication and versioning nightmares.

## The DataTex Way: Virtual Collections

In DataTex, all your content lives in a high-performance **SQLite Database**. Instead of physical folders, we use **Collections**.

### Key Concepts

1.  **The Database**: A single, unified repository for all your work.
2.  **Collections**: "Virtual Folders" that group related content. For example:
    - _Calculus 101_
    - _Linear Algebra_
    - _Exam Papers 2024_

### Benefits

- **Reuse**: A single file (e.g., "Derivative Definition") can belong to multiple Collections (e.g., "Calculus" AND "Exam Prep").
- **Speed**: Searching for "Theorem 5.1" scans the indexed database instantly, rather than reading thousands of text files.
- **Metadata**: Each file stores rich metadata (Difficulty, Tags, Subject) that goes beyond simple filenames.

## Using Collections

### Creating a Collection

1.  In the Sidebar, click the **+** icon.
2.  Select **New Collection**.
3.  Name it (e.g., "Geometry").

### Adding Files

You don't "save to a folder". You "tag" a file with a Collection.

- When creating a new file, the current active Collection is automatically assigned.
- You can move files between Collections by dragging and dropping in the Sidebar.

## Exercise profiles

Select an exercise in the database or open its registered `.tex` file in the editor. In the right panel, open **Metadata → Exercise profile**. All fields are optional.

- Set difficulty from 1 to 5, a whole number of minutes and suggested points. Both `2.5` and `2,5` work. An empty field means unknown. Zero is a saved value.
- Choose a cognitive level (Bloom), a question format and **Yes** or **No** for assessment suitability. Clear a selection to leave it unspecified.
- Write one learning objective or required concept per line. Each list accepts up to 100 distinct entries, up to 500 characters each. Use the existing chapter, section, exercise type and tag selectors for classification.

Choose **Save Metadata**. The database and editor share the resource profile. Saving leaves the `.tex` source untouched. For a standalone `.dtex`, changes belong to that file. If another window changed the profile, copy your edits and reopen the exercise before saving again.

Cards and Reading show difficulty, time and suggested points. Quick preview and comparison show more detail. In Document Creator, check **Properties → Source profile** in Library or Structure. Use **Document → Check sources** to refresh linked exercises. Suggestions belong to the source, so changing them leaves draft revisions and printed content unchanged.

## Reading and choosing exercises

Switch between **Table**, **Cards** and **Reading** to browse the same filtered results. Cards show the first page. Reading displays consecutive pages and lets you expand solutions. Use **Full page** if automatic margin trimming hides part of a diagram or footer.

Focus a table row or card and press **Space** for Quick preview. Use **↑ / ↓** to browse, **Enter** to add or remove a `.tex` file, **S** to show an available solution, **C** for the saved source, and **Esc** to return. These shortcuts apply to the focused row, card or preview surface. Inputs, buttons and the code editor keep their usual keys.

Choose **Compare exercises** in Quick preview or Organize. Use the **A** and **B** menus to change either exercise without changing the basket. The preview arrows browse B while A stays in place. In a narrow window, press **A** or **B** to switch views. In a wide window, you can link zoom and scrolling.

To substitute an exercise in Quick preview, choose a basket item for A and an exercise outside the basket for B. **Replace A with B** keeps A's position. Use **Undo** to revert the last basket change.

### Exercise actions

Open **…** on a `.tex` row, a card, or an exercise in **Structure** or **Library**. You can also right-click the row or card header, or press **Shift+F10** on the focused row or card. Only available actions appear. A plain `.tex` file works without an exercise profile.

- **Add to basket** keeps the existing order. For **Replace in basket**, start from an item in the basket and choose its replacement, or start from a new file and choose the position to replace. Preview the PDF or LaTeX before confirming. **Undo** restores the previous basket.
- **Similar exercises** lists candidates from loaded collections. The menu shows which fields match, such as concepts, goals, tags, chapters or words in the title. More matching fields come first. Check the content and difficulty yourself. In the database, candidates already in the basket are excluded.
- **Solutions and answers**, **Hints** and **Mistake library** open the available teaching material. In Reading, the hints action takes you to the controls under the exercise. In Structure, edits apply to that occurrence in the draft.
- **Check LaTeX file** runs a static check of the saved source and its dependencies. It does not create a draft or compile the file. **File history** lets you read a saved version without changing the source.

Grading rubric and variant actions appear only once those features are available. A plain `.tex` file works with the other actions without a profile. Similarity uses matching metadata, tags and title words, not mathematical equivalence; review the content yourself.

## Inserting the basket

1. Select the destination document and place the cursor or select text to replace. Use the checkboxes to collect exercises without opening them. Select all affects only visible `.tex` results.
2. Open **Organize** to drag exercises into order, use the arrows, or enter a position. Save a named selection for reuse. You can append a saved selection or replace the basket even when starting with an empty basket.
3. Check the document name on the bottom bar. **Add to** inserts the bodies in order at one cursor or selection inside the document body. If the destination changed or a source has unsaved edits, confirm whether to use the saved files.
   - If a file fails, **Nothing inserted** lists each affected path and reason. Cancel to keep everything, or choose **Insert only ready files**. If no file is ready, close the report and correct the problems.
   - When packages are required, choose **Review only ready files** for a partial batch. A complete batch goes straight to Package Studio. Review the body and preamble, then choose **Apply changes**. Returning to the editor without applying cancels the pending insertion.
   - Only inserted items leave the basket. Changing the selection, destination, editor contents, database or basket while the request is pending can invalidate it. Verify the cursor and retry. One editor undo reverses the batch, including changes to an embedded preamble. For an external preamble, use the separate restore action in Package Studio.
4. Alternatively, choose **New document from selection** and a new filename. Choose a destination collection when working across collections. Copy content to extract the bodies of full documents. Use `\input` for reusable fragments that can stay in their original locations. A full document or a preamble cannot be linked directly. If a fragment relies on paths that would break at the chosen location, use the draft export below.

Preview and insertion use files saved on disk. Save any edits you want included. **Combined** shows raw source files with their preambles. A PDF older than its source needs explicit confirmation before display. Build only trusted TeX: preview compilation disables shell escape, but TeX can still read local files. Stopping a batch lets the current file finish.

The current selection and named sets are local to the database path. Legacy sets belong to the first database that opens them; the original stored list is preserved. If a storage warning appears, keep the application open until you have saved your work elsewhere.

## Document Creator

In builds with `VITE_DOCUMENT_CREATOR=1`, choose **File → Document Creator**. Enter a title and start a blank draft, use the basket, or open a recent draft. To start from an existing draft while keeping the original unchanged, open it and choose **History and copies → Duplicate**.

The database has these shortcuts:

- **Document Creator** on the basket bar opens the same workspace. **From basket** uses the basket order and leaves the basket intact.
- In the table, select rows with Ctrl/Cmd or Shift. **Document Creator · From selected .tex files** uses only visible selected `.tex` rows in table order. Check the count before creating the draft.
- For one file, use **… → Document Creator**. Choose **From selected .tex files** to start with that file and keep your basket intact.
- **Drafts** opens the quick dialog. Use **Document Creator** inside an open draft to continue in the workspace with the same undo history.

In **Structure**, choose an occurrence or use the up and down arrow keys. **Library** searches `.tex` files in loaded collections. Preview a file first, then choose **Add** to append it. **Properties** lets you exclude an occurrence from composition, duplicate it or remove it. Excluding a parent also excludes its children.

**Exercise PDF** shows the source PDF when available. **LaTeX** shows the saved source. A local recovery copy displays as text. Use **Full-width reading** to hide both side panels. In a narrow window, the side buttons switch between the preview, the list and properties.

Choose **Document → Check composition** for diagnostics and the extracted bodies in order. Select a diagnostic to return to the occurrence. **Export** opens the same Document tab with the destination options.

In **Structure**, open **… → Edit item** to set **Points in this draft**. Use a comma or period and up to two decimal places. Leave the field blank for an unassigned value. Zero is an explicit value. Two drafts can use the same exercise with different points and solutions. The points stay in the draft and do not print.

**Replace** keeps the position, layout, points and child items. It removes the previous occurrence’s local text, questions, answers, hints and mistakes. Review any child content that refers to the previous exercise. **Undo** restores the entire change. From the same menu, **Check composition** checks the whole document, and **Draft history** opens its saved revisions.

### Splitting an exercise into subquestions

An exercise starts as a single question. To use only some of its parts, select the exercise in **Structure** and open **Properties → Subquestions**. The editor shows the LaTeX body, using the local text when the occurrence has an override.

1. Select the opening text and choose **Shared prompt**. For an `enumerate` list, include `\begin{enumerate}` in the prompt. Select the final `\end{enumerate}` and choose **Shared closing**. Both shared sections are optional and appear once.
2. Place the cursor before the next `\item` and choose **Split**, or select a complete item and split at both edges. Each split acts within one question. Select a question in the list to highlight its source. Use **Merge with next** to rejoin adjacent parts in their original order with matching inclusion settings.
3. Use the checkboxes to include questions and the arrows to change their order. Keep at least one selected. Under **Prerequisites**, select earlier questions that a question needs. An included question requires all its prerequisites to be included and come first. Remove related dependencies before splitting or merging.
4. Choose **Save**, then check **Document PDF**. Make sure LaTeX groups and environments still balance. The source PDF and LaTeX tabs continue to show the original exercise or local text. One **Undo** reverses the saved changes.

These settings apply to this occurrence only. **Single question → Remove split** restores the whole exercise after saving. If the body changes, composition stops. Reopen **Subquestions**, select each excerpt in source order, including omitted ones, and choose **Assign selection** each time. Check the shared text, order and prerequisites before **Confirm and save**. If the number of questions changed, you can start over with **Single question**.

### Choosing solutions and answers

Select an exercise or theorem in **Structure** and open **Properties → Solutions and answers**. The first time you open the dialog for an unchanged, unsplit exercise, DataTeX preselects its preferred final solution or proof if there is exactly one available. Review it before saving. To keep the exercise without answers, clear the selection and save.

1. Select one or more final solutions or proofs. For a local prompt or an uncertain match, search **Solutions from exercise** for another source in a loaded collection. Check the saved LaTeX before linking. Draft, archived, missing and empty files are unavailable. Linked answers must be UTF-8 `.tex` files up to 256 KiB.
2. Use **Add short answer** for a response written directly in the draft. For a split exercise, choose the entire exercise or a specific subquestion under **Applies to**.
3. Optionally enter the method, duration, grade level, solution length and prerequisites. A blank duration means unknown. To set reusable defaults, edit **Metadata** in the solution editor. The Creator copies these values when you select a method.
4. **Save** applies the choices to this occurrence in one undoable edit. **Cancel** discards your changes. The original files and library preferences stay unchanged.

**Document → Check sources** checks the prompt and saved answer files. Opening a draft also runs this check. If **Review answers** appears, reopen the dialog. After a prompt or subquestion edit, check each assignment and confirm. If an answer changed, compare **Previous version** with the current text before choosing **Use new version**. Remove or replace unavailable links.

Answers selected here stay in the local draft and its revision history. Document previews, insertions and exports omit them. An answer typed directly in the public LaTeX or added as a separate document node remains part of that document.

### Using hints in Reading and Creator

In **Reading** mode, open **Hints** on an exercise. Hints appear one level at a time: **Idea**, **Tool**, then **First step**. Use **Show …** to reveal the next level and **Hide hints** to start over. Hints are optional; nothing is revealed automatically.

To write or change reusable hints, choose **Edit hints** in Reading. Fill the levels in order and save. A later level requires the previous level. Each level is plain text or Markdown with LaTeX math and is limited to 2,000 characters. Saving keeps a revision of the exercise prompt. If the source `.tex` changes later, Reading hides the old hints until you review and save the editor again. A conflict message means the prompt or hints changed elsewhere; reload and compare before saving. **Remove hints** clears the library entry without modifying the exercise file.

In the Creator, select an exercise and open **Properties → Hints**. You can write hints for the entire exercise and, for split exercises, each included subquestion. **Import from library** copies the current saved library hints for the whole exercise into this occurrence. It is disabled if the library hints belong to an older prompt revision. Imported hints stay in the draft and do not update when the library changes. Use **Review and save** when the prompt or subquestions changed. Clearing all fields removes hints from the occurrence.

Configure printable help in **Document settings → Hints and help** for worksheets and notes:

- **Guided worksheet** prints ready hints after each exercise, with a label for each subquestion where assigned.
- **Separate booklet** collects only exercises with ready hints. It uses the document title block, preamble and page settings, prints an exercise heading and its hint levels, and omits the exercise prompt text.
- Choose Greek or English for generated hint labels and headings. **Deduct points when help is used** prints the deduction rule in the instructions and applies it once per exercise. Leave it unchecked for no point deduction.

Exams never include hints. Switching a draft to **Exam paper** hides the hint controls and clears the printable hint policy on save. Existing draft hints remain stored for later editing but are omitted from composition. A changed prompt or subquestion edit marks hints for review; composition with a hint policy reports a `hints` diagnostic until you confirm them in **Properties → Hints**. A booklet with no ready hints reports `noHints`. Saving the draft and printing without a hint policy remain available. Hints are LaTeX input: check the resulting PDF for formatting and balanced environments. Reusable library hints are stored separately from solution content and are never copied into the exercise `.tex`.

### Building activities from common mistakes

In **Reading**, open **Mistake library** on a `.tex` exercise. Choose **New mistake** and select **Conceptual**, **Procedural** or **Notation**. Enter the incorrect example, correct approach and explanation in LaTeX. For example, for `$x+1=2$`, use `$x=3$`, `$x=2-1=1$` and “Subtract one from both sides.” Link the entry to a concept and a grading criterion by name or code. The concept field suggests concepts from the exercise profile. Search by concept, criterion, type or incorrect example.

Choose **I reviewed this entry** once you have checked the mathematics and wording. Editing an entry clears its approval. **Save to library** saves all entries, including proposals. **Delete** takes effect on save. The exercise file stays unchanged. Each exercise can hold 32 entries. The concept and criterion allow 500 characters each; the other text fields allow 2,000 each. If someone else saves first, copy your edits before reopening the library.

In **Creator → Properties → Mistake library**, choose **Copy** beside a library entry or add one directly to this occurrence. The draft keeps an independent copy. **Do not print** is the default. Choose one activity per occurrence, select reviewed entries and choose Greek or English headings. For split exercises, review imported entries again and optionally link the activity to an included question. The activity follows the exercise and shows the question number in print order.

- **Find the mistake** prints only the selected incorrect examples.
- **Revision sheet** includes the errors, corrections and explanations. Exam papers omit this activity. Switching back to a worksheet restores it.
- **Multiple choice** suggests reviewed errors as distractors. Select the ones to use, enter the correct option and choose its position. The printed list has no answer mark. DataTeX rejects duplicate text after trimming spaces. Check that the options are mathematically distinct and exactly one is correct.

**Save to draft** applies the changes as one undoable edit. The concept and criterion stay private. Hint booklets omit all three activities. Check the document PDF before distribution.

If the prompt changes, **Review mistakes** appears on opening the draft or checking sources. Review each selected entry again, or choose **Do not print**. A stale printable activity blocks composition. Removing or excluding its target clears the activity and preserves the entries. To update the reusable library after a source change, review it in Reading. Existing draft copies remain independent.

### Previewing the document

Select **Document PDF**, choose the destination and press **Refresh PDF**. The destination also applies to **Export**. For a standalone document or a multi-file export, DataTeX compiles the saved draft with private copies of its dependencies. For **Active document**, place the cursor or selection in the document body before opening the Creator. The preview applies both preamble and body edits to a temporary copy of the current editor text, including unsaved edits. The original, its undo history and the database remain unchanged. Other linked sources use their saved contents.

Approve compilation only for trusted documents and dependencies. LaTeX runs with shell escape disabled. TeX and bibliography tools can still read local files. **Auto-refresh** asks for permission to compile subsequent edits to the same sources. It waits 850 ms after a saved revision while **Document PDF** is visible. New source paths require approval again. Press **Cancel** to stop a build and turn off automatic updates.

**Outdated PDF** identifies the last successful revision after an edit or a failed build. For external changes, return to the preview and refresh it before exporting. Expand **Compilation log** for details. When DataTeX can identify the item that caused the first error, use **Go to** to select that occurrence in **Structure**. Errors in shared setup or external tools may have no associated item. Closing the draft releases the temporary PDF.

### Building a document

Choose **Structure → Add item**. Start with a section and enter a plain-text title. Add a shared prompt **Inside** the section, then add exercises inside the prompt. **After** places the new item after the entire selected branch. **Properties** has arrows to reorder siblings, nest a branch under the previous item or move it out one level. A move, duplication or removal includes the children. **Undo** reverses the whole action.

- Use sections and subsections for headings. Shared prompts, exercises, theory, definitions, theorems, proofs, examples and free LaTeX accept TeX in the content field. **Table** starts with a `tabular` example. **Image / TikZ** accepts TikZ code or an existing PNG, JPEG or PDF from a loaded collection. The generated `\includegraphics` uses the first page of a PDF.
- In **Properties → Edit item**, choose **Edit a local copy of the saved source** to change one occurrence of an exercise. **Save** commits it to the draft. **Use original source → Save** resumes reading the library file. **Cancel** discards the form changes. Save any editor changes to disk before taking a local copy.
- The list shows positions. In the output, LaTeX numbers sections and subsections. Other numbered items count separately by type, in document order, skipping excluded branches and unnumbered items. Linked exercises are numbered by default. Enable **Print title** to also print their title. Turn off numbering if the source already includes it.
- **Start on a new page** inserts `\clearpage` before an item. A standalone **Page break** inserts `\newpage`. **Keep title with the start of the content** requests four lines of space using `needspace`. Large indivisible objects and explicit page breaks can still separate content from its title.
- **Answer space** offers 1–60 rows of lines, a grid or blank space. Rows can continue on a new page. The preview illustrates the pattern; the actual width and page breaks depend on the LaTeX layout.

Check the generated headings and bodies in **Document → Check composition** before exporting. Use a preamble and font that cover the characters in your titles and text.

### Document settings and templates

Choose **Practice worksheet**, **Lecture notes** or **Exam paper** when starting a draft or in **Document → Document settings**. Each layout prints the draft title and uses the visible items in **Structure**. Switching layouts preserves those items. **No template** keeps the title for the draft list and omits the generated title block and page settings.

- **Details:** enter the subject, grade, class group, author and date as you want them printed. Choose a PNG, JPEG or PDF logo from a loaded collection. If the logo becomes unavailable, replace it or clear the field before exporting.
- **Student:** enter one label per line, for example `Full name` and `Student number`. Each label gets a dotted line for the student to fill in. Leave the field blank to omit these lines. Use plain text for instructions and all document details.
- **Page:** set the header, footer, page numbers, A4/A5/Letter paper, four margins in millimetres and text size. For a specific font, choose XeLaTeX, LuaLaTeX or Automatic. The computer compiling the file needs the font and the glyphs for your text.

**Save** applies the form as one undoable change. To reuse the settings, expand **Save a personal template**, give it a unique name and choose **Save template**. This stores a separate copy on this device for the current database, including the date, logo reference and engine. The draft title and exercises stay out of the template. Saving the template is independent of saving or cancelling the draft settings.

New files use the selected page settings. When inserting into an open document, the title, details, logo, student fields and instructions accompany the content. The destination keeps its page layout and fonts. Check that its preamble supports the characters you insert.

### Assessment profiles

Choose **Exam paper → Assessment profile** when creating a draft or in **Document → Document settings**. The nine starting points are short quiz, one-period test, review test, mock Panhellenic exam, university exam, diagnostic test, assignment, project and custom. They are editable examples. Check your institution's requirements before using them.

The one-period test starts at 45 minutes and 20 points. The mock Panhellenic exam starts at 180 minutes and 100 points for four questions (4 × 25). Choosing another profile resets those targets. In **Document settings**, edit the topic, duration, question count and target points. Leave the duration blank for untimed work. Use a comma or a dot for decimals, for example `12,50`. The summary shows a possible equal split when exact. The question count and points are planning targets; the draft keeps its existing exercises and their individual scores.

For **Assignment** and **Project**, enter a due date, deliverables and instructions. Use **Add criterion** to enter a name and a percentage for each weight, for example 40%, 25%, 20% and 15%. A warning lets you save unfinished totals and return to them later.

The printed heading includes the topic and duration when supplied. Assignments and projects also print the due date, deliverables and instructions. Choose Greek or English for the labels. Write the content as plain text. Targets, criteria and percentages stay in the draft. General instructions on the **Student** tab print separately.

Switching to a worksheet, notes or **No template** hides the assessment and preserves it in the draft. Choose **Exam paper** again to resume. **Save a personal template** on an exam copies its profile, including any assignment details and deadline. Check these fields before reusing a template.

### Building an exam paper

Select **Exam paper** in **Document settings** to show five tabs. They share the selected item in **Structure**. Use the left and right arrow keys on the tab bar, or **Home** and **End**, to switch views.

- **Composition** shows the selected exercise, its LaTeX and the library.
- **Grading** lists visible exercises. Select a row to inspect it, or click its score or **Set points** to edit the occurrence.
- **Analysis** counts the included questions by type. A split exercise contributes each included subquestion. Use **Check composition** to find source and LaTeX issues.
- **Versions** offers the student paper, output destinations and **History** for saved draft revisions.
- **Preview** opens the document PDF controls. Check the order and labels before exporting.

To share an introduction across questions, choose **Structure → Add item → Topic**. Enter the title and the shared LaTeX. With the topic selected, choose **Add basket to group** under **Properties**, or add an **Exercise** with **Position → Inside**. To regroup an existing exercise, use **Properties → Move to topic or shared prompt**. Choose **Top level** to move it back out. The introduction prints once, before the group's exercises.

With Greek print labels, numbered topics follow **Α, Β, Γ, Δ** and their exercises follow **Α1, Α2, …**. English labels use the Latin alphabet. Hiding an item skips its whole branch. **Edit item → Printed label** overrides one position; clear it to restore automatic numbering. A manual label still takes a position. Turn off **Numbered** to skip the position entirely.

Use **Question type** to choose extended response, short answer, true/false, multiple choice, matching or assignment. An exercise starts with the supported type from its loaded library profile, or extended response. A blank local exercise offers **Insert LaTeX example**. Changing the type leaves your text intact. Write choices or matching columns in the exercise body.

Under **Properties → Subquestions**, split the text and optionally set each part's type. Enable **Label subquestions** to generate labels such as **α), β)** under **Α1**, or enter a custom label per part. For a LaTeX list, put `\begin{enumerate}` in the shared prompt, start each part with `\item` and place `\end{enumerate}` in the shared closing. Leave labels off for sources with their own printed labels.

### Setting the grading scale and scores

Open **Grading → Grading scale**. Choose **10**, **20** or **100**, or type a custom target. Enter a positive **Point increment**, for example `0,25`. Both fields accept a comma or a dot, up to two decimal places and a maximum of 10,000. The target must be an exact multiple of the increment. Greek menus display decimals with a comma.

Changing the scale in **Document settings** keeps existing scores. Check the rows marked **Scores outside the increment** and edit those values. Switching assessment profiles keeps a compatible increment. If the new target requires a different increment, the profile uses `0.25`.

1. Use **Topic target** to set an optional goal for a topic or subtopic. The row compares the current subtotal with this goal.
2. Select **Set points** or the existing score for an individual exercise. For a split exercise, open **Subquestion points**, enter the values for the included parts and save them together. A blank is unassigned. Enter `0` for an explicitly ungraded question.
3. Check **Remaining**, **Over target** and **Unscored**. For example, two parts worth `7,25` and `12,75` give `20 / 20` for a topic with a target of 20. The target adds no extra points.

The total includes each visible final question once. A parent exercise keeps its earlier score inactive while it contains subquestions or nested exercises. Hiding a branch excludes its scores; showing it restores them. Answer spaces and other layout items leave the exercise score active.

When you split a scored part again, the first piece keeps its points and the new pieces start blank. Merging adjacent parts combines their assigned points. Returning to **Single question** through the reset confirmation discards part scores and restores the original exercise score. Use **Undo** to recover the previous arrangement.

### Distributing points and converting a scale

Open **Grading → Distribute points**. Choose **Whole paper** or a visible topic with a target. If you have selected a topic with a target, the dialog starts there. Only the visible final questions in the chosen scope participate.

1. Choose **Equal distribution**, **Proportional to time** or **Proportional to difficulty**. For the last two methods, each included subquestion uses the same weight as its source exercise. If a weight is missing, update the source profile and refresh the sources, lock an existing score, or choose another method.
2. Select **Lock** to keep an existing score. You can also use **Lock these points** while editing a score. A blank score needs a value before you can lock it. Unlock a score to edit it again. Each locked score must fit the increment, and their sum must fit the target.
3. Compare **Current**, **New** and **Change**. A dash in **Change** means that a value is missing. **Cancel** discards the preview. **Apply** saves all changes together, including locks. **Undo** reverses the entire operation.

Each unlocked share rounds down to the selected increment. The remaining increments go to the largest fractional remainders, with ties settled in print order. For example, 20 points split equally among three questions in increments of `0.25` gives `6.75`, `6.75` and `6.50`.

To rescale assigned scores, open **Grading → Convert scale → Whole paper**. Choose the new target and increment. The preview subtracts locked scores from the target and divides the balance in proportion to the current unlocked scores. For example, lock the first `6.75` above and convert to 100 in increments of `0.05`. The result is `6.75`, `47.50` and `45.75`. One **Undo** restores the previous scale, scores and locks.

Review individual topic targets after changing the whole paper's scale. They stay at their original values. To fit one topic to its existing target, select it in **Allocation scope**. This keeps the paper's scale and all other scores unchanged.

### Choice groups, bonus and deductions

Set the exercise scores first. Open **Grading → Grading rules**. Each row represents one exercise, including its selected subquestions. Give each choice or bonus exercise a unique printed label.

1. Select **Add choice group**. Assign the alternatives to that group and enter how many exercises students must answer. For example, assign five exercises worth 5 points each to Group 1 and enter `3`. With one required 5-point exercise, every selection is worth 20 points.
2. Check the estimated minutes beside each required exercise and alternative. Source estimates are copied into the draft and can be edited. Enter any missing times. The range shown in **Grading** and **Analysis** excludes optional bonus work. If the longest selection exceeds the exam duration, revise the estimates, choices or duration.
3. Assign **Bonus** to optional extra credit. The bonus stays separate from the base target. For a 20-point exam with 2.25 bonus points, a maximum of `21` lets students recover lost marks and earn up to one point above the target. Leave the maximum blank to allow the full 22.25.
4. Enter positive deductions for wrong answers and help. For example, `0.25` for a wrong answer and `0.50` for help deduct a combined `0.75` if both apply. Each deduction applies once per required or selected exercise. Blank answers earn zero. Bonus exercises are exempt from deductions. Set **Minimum score** to `0` to prevent negative totals, enter a negative floor, or leave it blank for no lower limit.
5. Check the base, bonus, final score range and time range. **Save** records the rules in one revision. **Remove rules** clears the policy and leaves the individual scores in place.

Every alternative in a group must be worth the same number of points. Each exercise can have only one role. Automatic distribution and conversion keep the groups and bonus fixed and distribute the remaining points among required exercises. Adjust group scores manually if needed.

After moving, hiding, replacing or deleting exercises, review **Grading rules**. Restore missing exercises or remove missing links and revise the group. Inconsistent rules block export. The printed instructions use current exercise labels and include the deductions, limits and bonus. Private hints stay out of exam papers.

### Exam summary

The summary stays above the work area on all five exam tabs. Select an indicator with the mouse or use Tab and Enter. Closing an editor returns you to the same selection. After a jump to another tab, use **Return to previous view** at the start of the summary.

- **Points / target** opens the grading scale. **Remaining** or **Excess** shows the difference from the base target, excluding bonus. Select it to fill the first missing score or review the total in **Grading**.
- **Time** compares the estimated minutes with the exam duration. For example, `28–40′ / 45′` means all permitted choices fit. `≥14′` means the known estimates already account for at least 14 minutes. A dash means there is no usable estimate. Each visible exercise contributes once, including its subquestions. Optional bonus work is excluded.
- **Unknowns** counts missing scores and missing times. A score of zero is a value. Select the indicator to fill the first gap. **Analysis** shows the two counts separately and lets you edit individual times. Leave the minutes field blank to use the source estimate. For choice groups, edit the copied times in **Grading rules**.
- **Pages** opens the PDF preview or the most recent PDF export. The count comes from the last successful PDF in this session. **Old PDF** means you should refresh the preview before relying on its page count. Opening the summary does not start a compilation.
- **Findings** opens **Analysis** and runs the composition check if needed. A dash or `+ ?` means the check is pending. Select a score warning, topic target or exercise link to inspect the cause.

## Saving document drafts

**Append basket** creates another independent occurrence of each item, even if it already appears in the draft.

Each change saves immediately in the active project database. Wait for **Saved** before quitting. After a restart, open the last committed version from **Recent drafts**. **History → Restore** creates a new revision. **Duplicate** and **Save as** open an independent copy with its own history. If another window saved first, **Save as** preserves your changes separately.

Use **Check sources** to find missing exercises. A moved resource is located by its database ID. For an unavailable source, select a replacement from the loaded collections, use its recovery copy as local text, or remove that occurrence. Recovery copies contain the first available saved UTF-8 source up to 256 KiB. Images, dependencies and later external edits are excluded. The database retains this text and earlier versions after an exercise is removed. Keep it private.

### Checking a draft before composition

Choose **Check composition** in a saved draft. The report shows the proposed LaTeX engine. Expand **Packages** to inspect package options, definitions, dependency paths and the selected preamble. Select an underlined title to focus that occurrence in the draft. The file and line under each message identify where to look, including inside an imported file.

For example, if two exercises use `\label{q:one}`, the report points to the second occurrence. Give it a unique label and update any references meant for it. Save the source, then run the check again. Local text in a draft takes precedence over the linked file. A source change warning compares the saved file with its original recovery copy.

This check reads files without running TeX, writing files or resolving conflicts automatically. It can miss commands generated by macros or conditional branches. It does not verify installed packages or guarantee successful compilation. Run it again after changing files outside DataTeX.

### Using a saved draft

Choose **Export** in the workspace or **Destination** in the quick dialog. All four actions use the visible items in draft order. They check the current revision and saved sources again. Review warnings before continuing. Resolve missing inputs, cycles and incompatible package options first.

- **Active document:** Place a single cursor or selection inside the destination's `document` environment before opening Drafts. The target needs an embedded `\documentclass`. Review any proposed preamble changes and confirm replacement of selected text. One **Ctrl+Z** reverses both edits. The editor stays unsaved and the basket stays intact.
- **New standalone document (.tex):** Choose a collection and a new file. The document includes the preamble and the text of the exercises. Images and bibliography files remain linked relative to the chosen file. Keep those dependencies in place.
- **PDF file:** Choose a new filename and approve compilation only if you trust the sources. DataTeX builds a fresh PDF, checks it with PDFium and saves it without adding it to a collection. The draft stays open. Use **Open PDF** to read the saved file in DataTeX. During compilation, **Cancel** stops the job. Expand **Compilation log** to investigate errors.
- **Export multiple files:** Choose a collection, enter a new folder name, then select its parent directory. Compile `main.tex` from the new folder. `parts/` contains one numbered fragment per occurrence, including the extracted bodies of full documents. `assets/` holds referenced images and bibliographies when present. Move the entire folder together.

Both editable exports run without compiling TeX. Only the main `.tex` is registered in the selected collection. Clear **Open the main file in the editor after export** to stay in the draft. Choose a new name each time: existing files and folders are protected. If registration fails, DataTeX rolls back the new output.

Before sharing, review the content for private material and check the licences for exercises, images, local packages and font embedding. DataTeX asks for confirmation for PDF and multi-file exports. It cannot determine these rights automatically. Source packages exclude font files. The recipient needs the relevant fonts, TeX packages, engine and bibliography tools. Dynamic paths and complex local packages may require manual preparation.
