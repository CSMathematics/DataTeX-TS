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

## Saving document drafts

In builds with `VITE_DOCUMENT_CREATOR=1`, choose **Drafts** on the database bar. Enter a title and select **Blank draft** or **From basket**. The basket stays intact. **Append basket** creates another independent occurrence of each item, even if it already appears in the draft.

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
