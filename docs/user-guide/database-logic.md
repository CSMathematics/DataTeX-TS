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

## Reading and choosing exercises

Switch between **Table**, **Cards** and **Reading** to browse the same filtered results. Cards show the first page. Reading displays consecutive pages and lets you expand solutions. Use **Full page** if automatic margin trimming hides part of a diagram or footer.

Focus a table row or card and press **Space** for Quick preview. Use **↑ / ↓** to browse, **Enter** to add or remove a `.tex` file, **S** to show an available solution, **C** for the saved source, and **Esc** to return. These shortcuts apply to the focused row, card or preview surface. Inputs, buttons and the code editor keep their usual keys.

Choose **Compare exercises** in Quick preview or Organize. Use the **A** and **B** menus to change either exercise without changing the basket. The preview arrows browse B while A stays in place. In a narrow window, press **A** or **B** to switch views. In a wide window, you can link zoom and scrolling.

To substitute an exercise in Quick preview, choose a basket item for A and an exercise outside the basket for B. **Replace A with B** keeps A's position. Use **Undo** to revert the last basket change.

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

The database has three shortcuts:

- **Document Creator** on the basket bar opens the same workspace. **From basket** uses the basket order and leaves the basket intact.
- In the table, select rows with Ctrl/Cmd or Shift. **Document Creator · From selected .tex files** uses only visible selected `.tex` rows in table order. Check the count before creating the draft.
- **Drafts** opens the quick dialog. Use **Document Creator** inside an open draft to continue in the workspace with the same undo history.

In **Structure**, choose an occurrence or use the up and down arrow keys. **Library** searches `.tex` files in loaded collections. Preview a file first, then choose **Add** to append it. **Properties** lets you exclude an occurrence from composition, duplicate it or remove it. Excluding a parent also excludes its children.

**Exercise** shows the source PDF when available. **LaTeX** shows the saved source. A local recovery copy displays as text. Use **Full-width reading** to hide both side panels. In a narrow window, the side buttons switch between the preview, the list and properties.

Choose **Document → Check composition** for diagnostics and the extracted bodies in order. Select a diagnostic to return to the occurrence. **Export** opens the same Document tab with the destination options. The full document PDF is not available yet.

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

## Saving document drafts

**Append basket** creates another independent occurrence of each item, even if it already appears in the draft.

Each change saves immediately in the active project database. Wait for **Saved** before quitting. After a restart, open the last committed version from **Recent drafts**. **History → Restore** creates a new revision. **Duplicate** and **Save as** open an independent copy with its own history. If another window saved first, **Save as** preserves your changes separately.

Use **Check sources** to find missing exercises. A moved resource is located by its database ID. For an unavailable source, select a replacement from the loaded collections, use its recovery copy as local text, or remove that occurrence. Recovery copies contain the first available saved UTF-8 source up to 256 KiB. Images, dependencies and later external edits are excluded. The database retains this text and earlier versions after an exercise is removed. Keep it private.

### Checking a draft before composition

Choose **Check composition** in a saved draft. The report shows the proposed LaTeX engine. Expand **Packages** to inspect package options, definitions, dependency paths and the selected preamble. Select an underlined title to focus that occurrence in the draft. The file and line under each message identify where to look, including inside an imported file.

For example, if two exercises use `\label{q:one}`, the report points to the second occurrence. Give it a unique label and update any references meant for it. Save the source, then run the check again. Local text in a draft takes precedence over the linked file. A source change warning compares the saved file with its original recovery copy.

This check reads files without running TeX, writing files or resolving conflicts automatically. It can miss commands generated by macros or conditional branches. It does not verify installed packages or guarantee successful compilation. Run it again after changing files outside DataTeX.

### Using a saved draft

Open **Drafts**, open or create a draft, then choose **Destination**. All three actions use the visible items in draft order. They check the current revision and saved sources again. Review warnings before continuing. Missing inputs, cycles and incompatible package options must be resolved first.

- **Active document:** Place a single cursor or selection inside the destination's `document` environment before opening Drafts. The target needs an embedded `\documentclass`. Review any proposed preamble changes and confirm replacement of selected text. One **Ctrl+Z** reverses both edits. The editor stays unsaved and the basket stays intact.
- **New standalone document (.tex):** Choose a collection and a new file. The document includes the preamble and the text of the exercises. Images and bibliography files remain linked relative to the chosen file. Keep those dependencies in place.
- **Export multiple files:** Choose a collection, enter a new folder name, then select its parent directory. Compile `main.tex` from the new folder. `parts/` contains one numbered fragment per occurrence, including the extracted bodies of full documents. `assets/` holds referenced images and bibliographies when present. Move the entire folder together.

Only the main document is registered in the selected collection. Existing files and folders are protected. The export does not run TeX. Check the result using the required engine, fonts, packages and bibliography tools. Review the files for private material and redistribution rights before sharing. Dynamic paths and complex local packages may require manual preparation.
