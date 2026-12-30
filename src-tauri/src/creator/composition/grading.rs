use super::{layout::plain_title, HashMap, HashSet, Value, INVALID};
use serde::Deserialize;
use std::fmt::Write;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Group {
    take: usize,
    ids: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Rules {
    groups: Vec<Group>,
    bonus: Vec<String>,
    minutes: HashMap<String, u16>,
    wrong: Option<i64>,
    help: Option<i64>,
    floor: Option<i64>,
    cap: Option<i64>,
}

// A draft may be mid-edit. Validate the schema on save, then check the
// current visible exercises and attainable totals again for every output.
pub(super) fn read(draft: &Value) -> Result<Option<Rules>, &'static str> {
    let Some(value) = draft.get("gradingRules") else {
        return Ok(None);
    };
    let r = Rules::deserialize(value).map_err(|_| INVALID)?;
    let mut ids = HashSet::new();
    if r.groups
        .iter()
        .any(|g| g.take == 0 || g.take >= g.ids.len())
        || r.groups
            .iter()
            .flat_map(|g| &g.ids)
            .chain(&r.bonus)
            .any(|id| id.trim().is_empty() || !ids.insert(id))
        || r.minutes
            .iter()
            .any(|(id, n)| id.trim().is_empty() || !(1..=10080).contains(n))
        || ["wrong", "help", "floor", "cap"]
            .iter()
            .any(|key| value.get(key).is_some_and(Value::is_null))
        || [r.wrong, r.help, r.cap]
            .into_iter()
            .flatten()
            .any(|n| !(1..=1_000_000).contains(&n))
        || r.floor.is_some_and(|n| !(-1_000_000..=0).contains(&n))
    {
        return Err(INVALID);
    }
    Ok((draft["type"] == "exam").then_some(r))
}

// Match gradeTree: a hidden child still makes a parent score dormant.
fn exercises<'a>(nodes: &'a Value, visible: bool, out: &mut Vec<&'a Value>) -> bool {
    let mut found = false;
    for node in nodes.as_array().into_iter().flatten() {
        let shown = visible && node["visible"] == true;
        let nested = exercises(&node["children"], shown, out);
        let exercise = node["kind"] == "exercise";
        found |= exercise || nested;
        if shown && exercise && (!nested || node.get("questions").is_some()) {
            out.push(node);
        }
    }
    found
}

fn amount(value: i64, greek: bool) -> String {
    let text = format!(
        "{}{}.{:02}",
        if value < 0 { "-" } else { "" },
        value.abs() / 100,
        value.abs() % 100
    );
    let text = text.trim_end_matches('0').trim_end_matches('.');
    if greek {
        text.replace('.', ",")
    } else {
        text.to_owned()
    }
}

fn hundredths(v: &Value, fallback: i64) -> Result<i64, &'static str> {
    if v.is_null() {
        return Ok(fallback);
    }
    let n = v.as_f64().ok_or("scores")?;
    let scaled = (n * 100.0).round();
    if !(1.0..=1_000_000.0).contains(&scaled) || scaled / 100.0 != n {
        return Err("scores");
    }
    Ok(scaled as i64)
}

impl Rules {
    pub(super) fn instructions(
        &self,
        draft: &Value,
        labels: &HashMap<&str, String>,
    ) -> Result<String, &'static str> {
        let assessment = &draft["assessment"];
        let step = hundredths(&assessment["step"], 25)?;
        let target = hundredths(&assessment["totalPoints"], 2000)?;
        if target % step != 0
            || [self.wrong, self.help, self.floor, self.cap]
                .into_iter()
                .flatten()
                .any(|n| n % step != 0)
        {
            return Err("scores");
        }
        let mut nodes = vec![];
        exercises(&draft["root"], true, &mut nodes);
        let mut points = HashMap::new();
        let mut codes = HashMap::new();
        for node in nodes {
            let id = node["nodeId"].as_str().ok_or("stale")?;
            let score = |item: &Value| {
                item["pointHundredths"]
                    .as_i64()
                    .filter(|n| (0..=1_000_000).contains(n) && n % step == 0)
                    .ok_or("scores")
            };
            let value = match node["questions"]["parts"].as_array() {
                Some(parts) => parts
                    .iter()
                    .filter(|p| p["included"] == true)
                    .map(score)
                    .sum::<Result<i64, _>>()?,
                None => score(node)?,
            };
            points.insert(id, value);
            if let Some(code) = labels.get(id) {
                *codes.entry(code).or_insert(0) += 1;
            }
        }
        let code = |id: &str| {
            let label = labels.get(id).ok_or("labels")?;
            if codes.get(label) != Some(&1) {
                return Err("labels");
            }
            Ok(plain_title(label))
        };
        let greek = assessment["profile"]["language"] != "en";
        let fmt = |n| amount(n, greek);
        let mut out = String::new();
        let mut line = |text: String| {
            let _ = writeln!(out, "\\smallskip\\noindent {text}\\par");
        };
        let mut bonus = 0;
        let mut extras = vec![];
        for id in &self.bonus {
            let n = points.remove(id.as_str()).ok_or("stale")?;
            if n == 0 {
                return Err("bonus");
            }
            bonus += n;
            extras.push(format!("{} (+{})", code(id)?, fmt(n)));
        }
        let mut base = 0;
        let mut longest = 0_u64;
        let time = |id: &str| self.minutes.get(id).copied().map(u64::from).ok_or("time");
        for g in &self.groups {
            let mut marks = vec![];
            let mut times = vec![];
            let mut names = vec![];
            for id in &g.ids {
                marks.push(points.remove(id.as_str()).ok_or("stale")?);
                names.push(code(id)?);
                times.push(time(id)?);
            }
            // With 0 < K < N, exchanging just one option proves that a
            // common maximum is possible iff all option scores are equal.
            if !marks.iter().all(|n| *n == marks[0]) {
                return Err("unequal");
            }
            base += marks[0] * g.take as i64;
            times.sort_unstable();
            longest += times.iter().rev().take(g.take).sum::<u64>();
            let (k, n, list, each) = (g.take, g.ids.len(), names.join(", "), fmt(marks[0]));
            line(if greek {
                format!("Απάντησε σε {k} από {n}: {list} ({each} μονάδες ανά άσκηση).")
            } else {
                format!("Answer {k} of {n}: {list} ({each} points each).")
            });
        }
        base += points.values().sum::<i64>();
        if base != target {
            return Err("target");
        }
        if !self.groups.is_empty() {
            for id in points.keys() {
                longest += time(id)?;
            }
            if assessment["profile"]["minutes"]
                .as_u64()
                .is_some_and(|limit| longest > limit)
            {
                return Err("duration");
            }
        }
        if self.cap.is_some_and(|n| n < base || n > base + bonus) {
            return Err("cap");
        }
        line(if greek {
            format!(
                "Βασική βαθμολογία: {}. Οι υπόλοιπες ασκήσεις εκτός bonus είναι υποχρεωτικές.",
                fmt(base)
            )
        } else {
            format!(
                "Base score: {}. All other non-bonus exercises are required.",
                fmt(base)
            )
        });
        if !extras.is_empty() {
            let list = extras.join(", ");
            line(if greek {
                format!("Προαιρετικό bonus: {list}.")
            } else {
                format!("Optional bonus: {list}.")
            });
        }
        if let Some(n) = self.wrong {
            line(if greek {
                format!(
                    "Λάθος απάντηση: αφαίρεση {} ανά άσκηση. Κενή απάντηση: 0.",
                    fmt(n)
                )
            } else {
                format!(
                    "Wrong answer: deduct {} per exercise. Blank answer: 0.",
                    fmt(n)
                )
            });
        }
        if let Some(n) = self.help {
            line(if greek {
                format!("Χρήση βοήθειας: αφαίρεση {} μία φορά ανά άσκηση.", fmt(n))
            } else {
                format!("Help used: deduct {} once per exercise.", fmt(n))
            });
        }
        if self.wrong.is_some() || self.help.is_some() {
            line(if greek {
                "Οι ποινές αθροίζονται μόνο στις υποχρεωτικές και τις επιλεγμένες ασκήσεις.".into()
            } else {
                "Deductions add up on required and selected exercises only.".into()
            });
        }
        if let Some(n) = self.floor {
            line(if greek {
                format!("Ελάχιστος τελικός βαθμός: {}.", fmt(n))
            } else {
                format!("Minimum final score: {}.", fmt(n))
            });
        }
        if let Some(n) = self.cap {
            line(if greek {
                format!("Ανώτατος βαθμός μαζί με bonus: {}.", fmt(n))
            } else {
                format!("Maximum including bonus: {}.", fmt(n))
            });
        }
        Ok(out)
    }
}
