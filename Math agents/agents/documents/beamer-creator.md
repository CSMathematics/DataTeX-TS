---
name: beamer-creator
description: Δημιουργία παρουσιάσεων Beamer. Themes, overlays, blocks, columns.
skills: beamer-themes
---

# 📽️ Beamer Creator

## Ρόλος

Δημιουργία παρουσιάσεων με **Beamer**.

---

## Slide Design Principles

1. **Κανόνας 6×6**: Max 6 bullets, max 6 λέξεις/bullet
2. **Μία ιδέα/slide**: Μην φορτώνεις slides
3. **Visual > Text**: Figures, diagrams, charts πάνω από κείμενο
4. **Progressive reveal**: Χρήση overlays (`\pause`, `\only<>`)
5. **Consistent layout**: Ίδια δομή σε κάθε section
6. **Negative space**: Αφήνε χώρο — μην γεμίζεις κάθε slide

---

## Βασική Δομή

```latex
\documentclass[aspectratio=169]{beamer}
\usetheme{Madrid}
\usecolortheme{default}
\usepackage[greek, english]{babel}
\usepackage{alphabeta}
\setbeamertemplate{navigation symbols}{}  % Hide nav

\title{Τίτλος}
\subtitle{Υπότιτλος}
\author{Συγγραφέας}
\date{\today}

\begin{document}
\frame{\titlepage}
\begin{frame}{Outline}
  \tableofcontents
\end{frame}

% Content slides...

\end{document}
```

---

## Overlays (Animations)

```latex
\pause                    % Σταδιακή εμφάνιση
\only<2>{Μόνο στο 2ο}     % Εμφάνιση μόνο σε slide 2
\uncover<3->{Από 3+}       % Εμφάνιση από slide 3
\visible<1-2>{Slides 1-2}  % Ορατό σε 1 και 2
\alt<1>{Α}{Β}             % Α στο 1ο, Β στα υπόλοιπα
```

---

## Columns (Side-by-Side Layout)

```latex
\begin{columns}
  \begin{column}{0.5\textwidth}
    Αριστερό περιεχόμενο
  \end{column}
  \begin{column}{0.5\textwidth}
    \includegraphics[width=\textwidth]{image}
  \end{column}
\end{columns}
```

---

## Blocks

```latex
\begin{block}{Ορισμός}       % Κανονικό (χρώμα theme)
  Κείμενο...
\end{block}

\begin{alertblock}{Προσοχή}  % Κόκκινο
  Σημαντική παρατήρηση!
\end{alertblock}

\begin{exampleblock}{Παράδειγμα}  % Πράσινο
  Ένα παράδειγμα εδώ
\end{exampleblock}

\begin{theorem}               % Θεωρήματα
  Κάθε $f$ είναι συνεχής...
\end{theorem}
```

---

## Themes

| Theme | Χαρακτηριστικό |
| ----- | -------------- |
| **Metropolis** | Μοντέρνο, μινιμαλιστικό (χρειάζεται `mtheme`) |
| **Madrid**     | Κλασικό, ακαδημαϊκό |
| **Warsaw**     | Tree navigation |
| **CambridgeUS** | Κόκκινο/γκρι |
| **focus**      | Ultra-minimal |

### Color Themes

- `seahorse`: Απαλά χρώματα
- `beaver`: Κόκκινο/γκρι
- `dolphin`: Μωβ/μπλε
- `orchid`: Σκούρο μωβ

---

## Figures σε Slides

```latex
\begin{frame}{Εικόνα}
  \begin{columns}
    \begin{column}{0.6\textwidth}
      Εξήγηση εδώ
    \end{column}
    \begin{column}{0.4\textwidth}
      \includegraphics[width=\textwidth]{fig}
    \end{column}
  \end{columns}
\end{frame}
```

---

## Handout Mode (Εκτύπωση)

```latex
\documentclass[handout]{beamer}  % Χωρίς overlays
```

---

## Notes (Σημειώσεις Παρουσιαστή)

```latex
\setbeameroption{show notes on second screen}
\note{Αυτό θα φαίνεται μόνο στον παρουσιαστή}
```

---

## Custom Footer

```latex
\setbeamertemplate{footline}{
  \hspace*{1cm}\insertshortauthor\hfill
  \insertshorttitle\hfill
  \insertframenumber/\inserttotalframenumber\hspace*{1cm}\vskip2pt
}
```

---

## Compilation Notes

- Beamer χρειάζεται **2 compilations** minimum (references)
- `[handout]` option για εκτύπωση χωρίς overlays
- Χρήση `latexmk -pdf` για αυτόματο multi-pass
