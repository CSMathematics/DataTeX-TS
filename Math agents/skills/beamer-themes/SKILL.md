---
name: beamer-themes
description: Οδηγός παρουσιάσεων Beamer. Aspect ratios, Themes, Γραμματοσειρές και Handout mode.
---

# 📽️ Beamer Themes & Settings

Αυτό το Skill περιγράφει πώς παραμετροποιούμε μια παρουσίαση Beamer για βέλτιστο οπτικό και πρακτικό αποτέλεσμα.

---

## 1. Aspect Ratio (Αναλογία Οθόνης)

Οι σύγχρονες οθόνες, προτζέκτορες και τηλεοράσεις είναι 16:9. Το default του Beamer (4:3) φαίνεται ξεπερασμένο και αφήνει μαύρες μπάρες στις οθόνες.

**Χρησιμοποιούμε πάντα `aspectratio=169`** (εκτός αν ζητηθεί διαφορετικά):
```latex
\documentclass[aspectratio=169]{beamer} % 16:9 αναλογία (standard)
% \documentclass[aspectratio=43]{beamer}  % 4:3 αναλογία (legacy)
% \documentclass[aspectratio=1610]{beamer} % 16:10 (κάποια laptops)
```

---

## 2. Γραμματοσειρές (Fonts)

Η προεπιλεγμένη γραμματοσειρά του LaTeX (Computer Modern) δεν είναι βέλτιστη για παρουσιάσεις (έχει πολύ λεπτές γραμμές).

### Μοντέρνα Sans-Serif (Fira Sans - Προτείνεται):
Ιδανική όταν χρησιμοποιείται το θέμα `metropolis`:
```latex
\usepackage[sfdefault]{FiraSans} % Ενεργοποίηση Fira Sans
\usepackage[T1]{fontenc}
```

### Άλλες επιλογές για Beamer:
- **Carlito** (αντικαταστάτης Calibri): `\usepackage[sfdefault,lf]{carlito}`
- **Lato**: `\usepackage[default]{lato}`

*(Σημείωση: Αν χρησιμοποιείς XeLaTeX, το κάνεις μέσω `\setmainfont{...}`)*

---

## 3. Θέματα (Themes) & Colors

Ορισμός θέματος: `\usetheme{ΟΝΟΜΑ}` και `\usecolortheme{ΟΝΟΜΑ}`.

| Θέμα | Περιγραφή | Ιδανικό για... |
|------|-----------|----------------|
| **Metropolis** | (*Απαιτεί το πακέτο `mtheme`*). Το πιο μοντέρνο, μινιμαλιστικό, clean design. Δεν έχει ενοχλητικά boxes. Χρησιμοποιεί progress bar αντί για κουκίδες στο κάτω μέρος. | Tech talks, σύγχρονα μαθήματα |
| **Madrid** | Το κλασικό "μπλε" θέμα. Καθαρό header/footer με όνομα, τίτλο και σελίδες. Συμπαγή color blocks. | Ακαδημαϊκά, formal, σχολείο |
| **Boadilla**| Σαν το Madrid, αλλά χωρίς να είναι τόσο φορτωμένο χρωματικά στα blocks. Πιο "ανοιχτό". | Μαθήματα με πολύ κείμενο |
| **CambridgeUS** | Κόκκινο/Γκρι χρώμα. Ακαδημαϊκό look με footer navigation. | Επίσημες παρουσιάσεις |
| **Warsaw** | Με navigation tree στο header (gradient χρώμα). Δείχνει ακριβώς σε ποιο section βρίσκεσαι. | Μεγάλες παρουσιάσεις (>40 slides) |

**Μην ξεχνάς:** Να κρύβεις ΠΑΝΤΑ τα (ξεπερασμένα) εικονίδια πλοήγησης (navigation symbols) κάτω δεξιά.
```latex
\setbeamertemplate{navigation symbols}{}
```

---

## 4. Handout Mode & Σημειώσεις (Notes)

Πολύ συχνά θέλουμε να εκτυπώσουμε τις διαφάνειες σε PDF για τους μαθητές/ακροατήριο, ή να έχουμε σημειώσεις για εμάς.

### Handout Mode (Χωρίς Animations)
Αν μια διαφάνεια έχει `\pause` 5 φορές, θα φτιάξει 5 σελίδες στο PDF. Το `[handout]` αγνοεί τα `\pause` και τα overlays, φτιάχνοντας **1** σελίδα ανά frame (ιδανικό για εκτύπωση).
```latex
\documentclass[aspectratio=169, handout]{beamer}
```

### Notes (Σημειώσεις Παρουσιαστή)
Προσθήκη σημειώσεων που δεν φαίνονται στην κύρια διαφάνεια:
```latex
\begin{frame}{Τίτλος}
  Κείμενο διαφάνειας...
  
  \note{Αυτό εδώ το βλέπει μόνο ο παρουσιαστής αν έχει 2η οθόνη!}
\end{frame}
```
**Ενεργοποίηση προβολής Notes (σε διπλή οθόνη PDF):**
```latex
\usepackage{pgfpages}
\setbeameroption{show notes on second screen=right}
```
