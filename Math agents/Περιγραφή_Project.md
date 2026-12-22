## 📁 Τι υπάρχει στον φάκελο «Math agents»
Αυτός είναι το **EduTeX** — ένα ενιαίο σύστημα AI agents για:
1. **Education** — Δημιουργία εκπαιδευτικού υλικού μαθηματικών (φύλλα εργασίας, διαγωνίσματα, λύσεις)
2. **Documents** — Δημιουργία LaTeX εγγράφων (άρθρα, παρουσιάσεις, σχηματικά, πίνακες)
### Δομή φακέλων
| Φάκελος | Τι περιέχει |
|----------|-------------|
| `agents/education/` | 12 agents για εκπαίδευση (π.χ. exercise-generator, exam-creator, solution-writer) |
| `agents/documents/` | 7 agents για έγγραφα (π.χ. document-builder, tikz-expert, beamer-creator) |
| `skills/` | **7 specialized skills** (βλ. παρακάτω) |
| `workflows/education/` | 15+ commands (slash commands) για εκπαίδευση |
| `workflows/documents/` | 15+ commands για έγγραφα |
| `syllabus/` | Υλικό ανά τάξη (Γυμνάσιο/Λύκειο/ΕΠΑΛ) για έλεγχο προαπαιτούμενων |
| `scripts/` | Python scripts για testing και compilation |
| `api/` | Backend API endpoints |
---
## 🧩 Τι είναι τα **Skills** και πώς δουλεύουν
Τα **Skills** είναι **διαμοιραζόμενες βιβλιοθήκες γνώσης και εργαλείων** που χρησιμοποιούν οι agents. Σκέφτου τα ως «ψηφιακά εγχειρίδια + scripts» που δίνουν στους agents εξειδικευμένη ικανότητα.
### Οι 7 Skills του EduTeX
| Skill | Τι κάνει | Χρησιμοποιείται από |
|-------|----------|-------------------|
| **latex-core** | Κανόνες LaTeX: load order πακέτων, engines (pdfLaTeX/XeLaTeX/LuaLaTeX), μαθηματική τυπογραφία Ελληνικά, compilation checklist, custom styles (Philomatheia) | **Όλοι** οι agents (βάση) |
| **tikz-library** | Custom TikZ/PGFPlots styles (`aks_on`, `belh ar`, `grafikh parastash`, `labelbox`), tkz-euclide patterns, mindmaps | `tikz-expert`, `exercise-generator` |
| **beamer-themes** | Οδηγίες για aspect ratio (16:9), fonts (Fira Sans), themes (Metropolis, Madrid, Boadilla...), handout mode, notes | `beamer-creator` |
| **clean-numbers** | Επιλογή «φιλικών» αριθμών για ασκήσεις (ακέραιοι, απλά κλάσματα, √2, π) — αποφυγή περίπλοκων λύσεων. Έχει script `verify.py` για έλεγχο | `exercise-generator`, `isomorphic-generator` |
| **syllabus-checker** | Έλεγχος ότι η άσκηση ταιριάζει στην ύλη της τάξης (διαβάζει αρχεία στο `syllabus/`). Έχει script `check_prerequisites.py` | `exam-creator`, `difficulty-calibrator`, `prerequisite-checker` |
| **pedagogical-patterns** | Παιδαγωγικοί κανόνες: cognitive load (ένα ζητούμενο/ερώτημα), scaffolding (3 επίπεδα βοήθειας), pitfalls (συχνά λάθη), σχολική ορολογία | `solution-writer`, `hint-generator`, `rubric-designer`, `pitfall-detector` |
| **document-structure** | Multi-file projects (`\include` vs `\input`), TOC/LOF/LOT, cross-references με `cleveref`, index, appendix | `document-builder`, `template-curator` |
### Πώς φορτώνονται τα Skills
```
User Request
→ Domain Detection (Education ή Documents)
→ Load Agent (π.χ. exercise-generator)
→ Load Agent's Skills (π.χ. latex-core + clean-numbers)
→ Execute
```
Στο `GEMINI.md` βλέπεις ποιο skill χρησιμοποιεί κάθε agent (π.χ. `exercise-generator` → `latex-core, clean-numbers`).
### Παράδειγμα ροής
Λες: **"/worksheet Παραγώγος, 10 ασκήσεις, μεσαία"**
1. Ο **orchestrator** βλέπει «φύλλαδίο/ασκήσεις» → domain **Education**, agent **exercise-generator**
2. Φορτώνει τα skills: **latex-core** + **clean-numbers**
3. Ο agent:
- Διαβάζει το `syllabus/` για να ξέρει τι ξέρει η τάξη (syllabus-checker logic)
- Δημιουργεί εξισώσεις με **καθαρές λύσεις** (clean-numbers verify.py)
- Γράφει LaTeX με σωστό **preamble load order** και **Ελληνικούς τελεστές** (latex-core)
- Παραγώνει το `.tex` αρχείο
---
## 🎯 Πώς το χρησιμοποιείς (γρήγορα)
| Θέλεις να κάνεις | Γράφεις |
|-----------------|---------|
| Φύλλο ασκήσεων | `/worksheet Παράγωγος, 15 ασκήσεις, Β' Λυκείου` |
| Διαγώνισμα | `/exam Όρια & Συνέχεια, 2 ώρες, Γ' Λυκείου` |
| Λύσεις βήμα-βήμα | `/solutions worksheet_v1.tex` |
| Νέο έγγραφο (article) | `/document article, Διπλωματική Εργασία` |
| Σχήμα TikZ | `/figure γράφημα συνάρτησης f(x)=x²e^{-x}` |
| Παρουσίαση | `/presentation 15 slides, Μηχανική Μάθηση` |
| Έλεγχος προαπαιτούμενων | `/prerequisites Συνάρτηση, Γ' Λυκείου` |
