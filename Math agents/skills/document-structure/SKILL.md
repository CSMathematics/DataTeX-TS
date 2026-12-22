---
name: document-structure
description: Δομή μεγάλων εγγράφων, Multi-file management, Cross-references, TOC, Index, Glossaries.
---

# 🏗️ Document Structure

Αυτό το Skill περιγράφει τη σωστή δόμηση και διαχείριση **μεγάλων** και **πολύπλοκων** εγγράφων (π.χ. Βιβλία, Διπλωματικές, Φροντιστηριακά βοηθήματα).

---

## 1. Multi-file Projects (`\include` vs `\input`)

Γράφοντας ένα ολόκληρο βιβλίο σε ένα `main.tex` δημιουργεί χάος. Πρέπει να σπάμε το έγγραφο σε κομμάτια (αρχεία). Υπάρχουν δύο εντολές για εισαγωγή αρχείων:

### `\input{filename}`
- Απλά κάνει "Copy-Paste" τον κώδικα του `filename.tex` σε εκείνο το σημείο.
- ΔΕΝ αλλάζει σελίδα (page break).
- Σε ένα μεγάλο project, χρησιμοποιείται για να φορτώσουμε το `preamble` (δηλ. τα packages και τις ρυθμίσεις) πριν το `\begin{document}`, ή για μικρά κομμάτια κειμένου (π.χ. ασκήσεις).

### `\include{filename}`
- Βάζει υποχρεωτικά **αλλαγή σελίδας (page break)** πριν και μετά την εισαγωγή.
- Φτιάχνει ξεχωριστό `.aux` αρχείο για κάθε `.tex` (ταχύτητα στο compiling).
- Επιτρέπει τη χρήση του `\includeonly{ch1,ch2}` στο preamble, το οποίο κάνει compile ΜΟΝΟ αυτά τα κεφάλαια (αλλά κρατάει σωστή την αρίθμηση των σελίδων, των σχημάτων κλπ από τα άλλα (αόρατα πλέον) κεφάλαια!).
- Χρησιμοποιείται **αποκλειστικά για Κεφάλαια (`\chapter`)** στο κυρίως σώμα (μετά το `\begin{document}`).

**Δομή Μεγάλου Project:**
```text
project/
├── main.tex
├── setup/
│   ├── packages.tex   (Περιέχει usepackage...)
│   └── commands.tex   (Περιέχει newcommand...)
└── chapters/
    ├── 01_intro.tex   (Ξεκινάει με \chapter{Εισαγωγή})
    └── 02_theory.tex
```

**main.tex:**
```latex
\documentclass[12pt, a4paper]{book}
\input{setup/packages}
\input{setup/commands}

% \includeonly{chapters/02_theory} % Αν βγάλεις το %, κάνει compile ΜΟΝΟ το 2

\begin{document}
  \frontmatter
  \tableofcontents
  
  \mainmatter
  \include{chapters/01_intro}
  \include{chapters/02_theory}
  
  \backmatter
  % Bibliography, Index...
\end{document}
```

---

## 2. Table of Contents & Lists

Δημιουργία πινάκων δομής:
- **TOC (Περιεχόμενα):** `\tableofcontents`
- **LOF (Σχήματα):** `\listoffigures`
- **LOT (Πίνακες):** `\listoftables`

*(Όλα αυτά απαιτούν **τουλάχιστον 2 compilations** για να εμφανιστούν/ενημερωθούν).*

---

## 3. The Cross-Reference Protocol (`\label`)

Για να είναι ένα έγγραφο διαδραστικό, ΔΕΝ γράφουμε ποτέ hard-coded νούμερα (`Το σχήμα 1.2...`). 

### Ο Κανόνας του `\label`:
Ένα `\label{key}` πρέπει να μπαίνει **ΜΕΤΑ** το στοιχείο που αλλάζει τον Counter.
- Σε `\section{}`, μπαίνει **ακριβώς από κάτω** (ή δίπλα).
- Σε `\begin{figure}`, μπαίνει **ΜΕΣΑ** στο περιβάλλον, αλλά **ΜΕΤΑ** το `\caption{}`. Ποτέ πριν το caption!
- Σε εξισώσεις, μπαίνει πριν το `\end{equation}`.

### Naming Convention (Προθέματα):
- Κεφάλαια/Ενότητες: `ch:`, `sec:`, `subsec:`
- Σχήματα/Εικόνες: `fig:`
- Πίνακες: `tab:`
- Εξισώσεις/Τύποι: `eq:`
- Κώδικας: `lst:`

### Η Μαγεία του `cleveref`:
Αντί για `Στο σχήμα \ref{fig:1}`, φορτώνουμε το `\usepackage{cleveref}` **(ΜΕΤΑ το hyperref)**.
Χρησιμοποιούμε: `\cref{fig:1}`. Το πακέτο βάζει αυτόματα τη λέξη "Σχήμα", "Εξίσωση", "Κεφάλαιο" ανάλογα με τη γλώσσα του `babel`!

```latex
\usepackage[colorlinks=true, linkcolor=blue]{hyperref} % Πάντα σχεδόν τελευταίο
\usepackage[greek]{cleveref} % ΑΚΡΙΒΩΣ ΜΕΤΑ το hyperref

% ...
Όπως φαίνεται στο \cref{fig:myplot} και αποδεικνύεται στην \cref{eq:euler}...
```

---

## 4. Ευρετήριο Όρων (Index)

Ιδανικό για Βιβλία. Απαιτεί το πακέτο `makeidx`.

```latex
\usepackage{makeidx}
\makeindex % Στο preamble
% ...
Η έννοια της \index{παράγωγος} παραγώγου...
% ...
\printindex % Στο τέλος του εγγράφου
```
*(Απαιτεί ειδικό compiler step: `makeindex main.idx`).*

---

## 5. Παράρτημα (Appendix)

```latex
\appendix
\chapter{Αποδείξεις Θεωρημάτων}
```
Η εντολή `\appendix` αλλάζει την αρίθμηση των επόμενων κεφαλαίων από 1, 2, 3... σε Α, Β, Γ...
