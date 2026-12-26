use serde_json::{Value, json};

use super::*;
use crate::Section::{Attention, Done, Recent, Working};
use crate::Status as S;

/// Marks a field that older servers do not send.
const ABSENT: &str = "<absent>";

/// The time `minute` minutes past twelve. Threads were last visited at 10, and now is 30.
fn at(minute: i32) -> String {
    format!("2026-12-24T12:{minute:02}:00.000Z")
}

/// A visited thread without runs, changed by `fields`.
fn thread(id: &str, fields: Value) -> Value {
    let mut thread = json!({
        "id": id, "title": id, "projectId": "p", "creationSource": "web", "status": "idle",
        "lineage": { "parentThreadId": null, "relationshipToParent": null },
        "activityRunStatus": null, "latestRunId": null, "pendingRuntimeRequest": null,
        "lastVisitedAt": at(10), "updatedAt": at(25), "archivedAt": null, "settledOverride": null,
    });
    for (key, value) in fields.as_object().unwrap() {
        thread[key] = value.clone();
    }
    thread
        .as_object_mut()
        .unwrap()
        .retain(|_, value| *value != ABSENT);
    thread
}

/// A thread whose last run ended with `status` at `minute`.
fn ended(status: &str, minute: i32, fields: Value) -> Value {
    let mut ended =
        json!({ "latestRunId": "run", "status": status, "latestRunCompletedAt": at(minute) });
    for (key, value) in fields.as_object().unwrap() {
        ended[key] = value.clone();
    }
    ended
}

/// A thread whose run is open and reports `activity`.
fn active(activity: &str, fields: Value) -> Value {
    let mut active = json!({ "latestRunId": "run", "status": "running", "latestRunCompletedAt": null, "activityRunStatus": activity });
    for (key, value) in fields.as_object().unwrap() {
        active[key] = value.clone();
    }
    active
}

fn asks(kind: &str, minute: i32) -> Value {
    json!({ "kind": kind, "createdAt": at(minute) })
}

fn child_of(parent: &str) -> Value {
    json!({ "parentThreadId": parent, "relationshipToParent": "subagent" })
}

fn rows(threads: Vec<Value>) -> Vec<Row> {
    let shell = Shell {
        threads: threads
            .into_iter()
            .map(|thread| serde_json::from_value(thread).unwrap())
            .map(|thread: Thread| (thread.id.clone(), thread))
            .collect(),
        ..Shell::default()
    };
    match panel_state(&shell, at(30).parse().unwrap()) {
        PanelState::Live { rows, .. } => rows,
        other => panic!("{other:?}"),
    }
}

fn place(rows: &[Row], id: &str) -> Option<(S, Section)> {
    rows.iter()
        .find(|row| row.id == id)
        .map(|row| (row.status, row.section))
}

#[test]
fn a_thread_by_itself() {
    let task = |fields: Value| json!([fields]);
    #[rustfmt::skip]
    let cases = [
        ("no runs", json!({}), None),

        ("permission", json!({ "pendingRuntimeRequest": asks("command", 20) }), Some((S::Approval, Attention))),
        ("question", json!({ "pendingRuntimeRequest": asks("user_input", 20) }), Some((S::Input, Attention))),
        ("expired sign-in asks nothing", json!({ "pendingRuntimeRequest": asks("auth_refresh", 20) }), None),
        ("work only the user can finish", json!({ "pendingBackgroundTasks": task(json!({ "kind": "command", "needsUserAction": true })) }), Some((S::Action, Attention))),
        ("a question goes before that work", json!({ "pendingRuntimeRequest": asks("user_input", 20), "pendingBackgroundTasks": task(json!({ "kind": "command", "needsUserAction": true })) }), Some((S::Input, Attention))),
        ("guest message", json!({ "pendingGuestMessageCount": 1 }), Some((S::Request, Attention))),
        ("a request goes before its run", active("waiting", json!({ "pendingRuntimeRequest": asks("command", 20) })), Some((S::Approval, Attention))),

        ("preparing", active("preparing", json!({})), Some((S::Working, Working))),
        ("running", active("running", json!({})), Some((S::Working, Working))),
        ("queued without activity", json!({ "latestRunId": "run", "status": "queued" }), Some((S::Working, Working))),
        ("provider work without a run", json!({ "activityRunStatus": "running" }), Some((S::Working, Working))),
        ("blocked on another thread", active("running", json!({ "blockedOnThreadWait": true })), Some((S::Waiting, Working))),
        ("waits for a subagent", ended("completed", 20, json!({ "pendingBackgroundTasks": task(json!({ "kind": "subagent" })) })), Some((S::Waiting, Working))),
        ("waits for an awaited command", ended("completed", 20, json!({ "pendingBackgroundTasks": task(json!({ "kind": "command", "awaited": true })) })), Some((S::Waiting, Working))),
        ("left a dev server running", ended("completed", 20, json!({ "pendingBackgroundTasks": task(json!({ "kind": "command" })) })), Some((S::Done, Done))),

        ("failed", ended("failed", 20, json!({})), Some((S::Failed, Attention))),
        ("failed before the visit", ended("failed", 5, json!({})), None),
        ("failed with a subagent left", ended("failed", 20, json!({ "pendingBackgroundTasks": task(json!({ "kind": "subagent" })) })), Some((S::Failed, Attention))),
        ("failed without an end, dated by its start", ended("failed", 20, json!({ "latestRunCompletedAt": null, "latestRunStartedAt": at(5) })), None),
        ("failed, never visited", ended("failed", 5, json!({ "lastVisitedAt": null })), Some((S::Failed, Attention))),
        ("usage limit stays after the visit", ended("failed", 5, json!({ "lastErrorClass": "usage_limit" })), Some((S::Limited, Attention))),

        ("done", ended("completed", 20, json!({})), Some((S::Done, Done))),
        ("done and visited", ended("completed", 5, json!({})), Some((S::Done, Recent))),
        ("done, never visited", ended("completed", 20, json!({ "lastVisitedAt": null })), None),
        ("scheduled check with nothing to say", ended("completed", 20, json!({ "latestRunQuiet": true })), None),
        ("quiet and visited", ended("completed", 5, json!({ "latestRunQuiet": true })), None),
        ("stopped", ended("interrupted", 20, json!({})), None),
        ("cancelled", ended("cancelled", 20, json!({})), None),
        ("older server without an end time", json!({ "latestRunId": "run", "status": "completed" }), Some((S::Done, Done))),

        ("archived", ended("completed", 20, json!({ "archivedAt": at(21) })), None),
        ("settled", ended("completed", 20, json!({ "settledOverride": "settled" })), None),
        ("subagent", ended("completed", 20, json!({ "lineage": child_of("x") })), None),
        ("side chat", ended("completed", 20, json!({ "lineage": { "sideChat": true } })), None),
        ("workflow step", ended("completed", 20, json!({ "lineage": { "workflowStep": true } })), None),

        ("snoozed", ended("completed", 20, json!({ "snoozedAt": at(15), "snoozedUntil": at(40) })), None),
        ("woke", json!({ "snoozedAt": at(15), "snoozedUntil": at(30) }), Some((S::Woke, Attention))),
        ("woke before the visit", json!({ "snoozedAt": at(1), "snoozedUntil": at(5) }), None),
        ("woke goes before done", ended("completed", 20, json!({ "snoozedAt": at(15), "snoozedUntil": at(29) })), Some((S::Woke, Attention))),
        ("new question ends a snooze", json!({ "snoozedAt": at(15), "snoozedUntil": at(40), "pendingRuntimeRequest": asks("user_input", 20) }), Some((S::Input, Attention))),
        ("old question does not", json!({ "snoozedAt": at(15), "snoozedUntil": at(40), "pendingRuntimeRequest": asks("user_input", 5) }), None),
        ("new work for the user ends a snooze", json!({ "snoozedAt": at(15), "snoozedUntil": at(40), "pendingBackgroundTasks": task(json!({ "kind": "command", "needsUserAction": true, "needsUserActionAt": at(20) })) }), Some((S::Action, Attention))),
        ("old permission still ends a snooze", json!({ "snoozedAt": at(15), "snoozedUntil": at(40), "pendingRuntimeRequest": asks("command", 5) }), Some((S::Approval, Attention))),
        ("guest ends a snooze", json!({ "snoozedAt": at(15), "snoozedUntil": at(40), "pendingGuestMessageCount": 1 }), Some((S::Request, Attention))),
        ("new failure ends a snooze", ended("failed", 20, json!({ "snoozedAt": at(15), "snoozedUntil": at(40) })), Some((S::Failed, Attention))),
        ("old failure does not", ended("failed", 12, json!({ "snoozedAt": at(15), "snoozedUntil": at(40) })), None),
        ("a wake by failure seen since is over", ended("failed", 20, json!({ "snoozedAt": at(15), "snoozedUntil": at(29), "lastVisitedAt": at(22) })), None),
    ];
    for (name, fields, expected) in cases {
        assert_eq!(
            place(&rows(vec![thread("t", fields)]), "t"),
            expected,
            "{name}"
        );
    }
}

/// What a listed parent shows for the threads hidden under it.
#[test]
fn a_parent_and_its_children() {
    let idle = || ended("completed", 5, json!({ "latestRunRequestedAt": at(21) }));
    let approval = || {
        active(
            "waiting",
            json!({ "pendingRuntimeRequest": asks("command", 20), "lineage": child_of("p") }),
        )
    };
    let question = || {
        active(
            "waiting",
            json!({ "pendingRuntimeRequest": asks("user_input", 20), "lineage": child_of("p") }),
        )
    };
    let with = |mut fields: Value, key: &str, value: Value| {
        fields[key] = value;
        fields
    };
    let link_card = json!({ "kind": "user_input", "createdAt": at(20), "userOnly": true });
    let sign_in = json!([{ "kind": "command", "needsUserAction": true }]);
    let side_chat = json!({ "parentThreadId": "p", "sideChat": true });
    let quiet = Some((S::Done, Recent));
    let busy = Some((S::Working, Working));
    let input = Some((S::Input, Attention));
    let approve = Some((S::Approval, Attention));

    #[rustfmt::skip]
    let cases = [
        ("permission", idle(), approval(), approve),
        ("permission while the parent works", active("running", json!({})), approval(), approve),
        ("question", idle(), question(), input),
        ("question the working parent answers", active("running", json!({ "latestRunRequestedAt": at(21) })), question(), busy),
        ("question the parent is about to answer", with(idle(), "latestRunRequestedAt", json!(at(19))), question(), quiet),
        ("question to a parent the user stopped", ended("interrupted", 21, json!({ "latestRunRequestedAt": at(19) })), question(), input),
        ("link card while the parent works", active("running", json!({})), with(question(), "pendingRuntimeRequest", link_card.clone()), input),
        ("link card after the child's run", idle(), ended("completed", 21, json!({ "lineage": child_of("p"), "pendingRuntimeRequest": link_card })), input),
        ("sign-in while the parent works", active("running", json!({})), json!({ "lineage": child_of("p"), "pendingBackgroundTasks": sign_in }), input),
        ("question after the child's run", idle(), with(question(), "activityRunStatus", json!(null)), quiet),
        ("permission after the child's run", idle(), with(approval(), "activityRunStatus", json!(null)), quiet),
        ("permission of an agent that outlives the child's run", idle(), with(with(approval(), "activityRunStatus", json!(null)), "runningSubagentCount", json!(1)), approve),
        ("question of an agent that outlives the child's run", idle(), with(with(question(), "activityRunStatus", json!(null)), "runningSubagentCount", json!(1)), quiet),
        ("older server without activity", idle(), json!({ "status": "waiting", "activityRunStatus": ABSENT, "pendingRuntimeRequest": asks("command", 20), "lineage": child_of("p") }), approve),
        ("subagent of the provider", idle(), with(approval(), "creationSource", json!("provider")), quiet),
        ("side chat question while the parent works", active("running", json!({})), json!({ "lineage": side_chat, "pendingRuntimeRequest": asks("user_input", 20) }), input),
        ("fork", idle(), with(approval(), "lineage", json!({ "parentThreadId": "p", "relationshipToParent": "fork" })), quiet),
        ("ends the parent's snooze", with(with(idle(), "snoozedAt", json!(at(25))), "snoozedUntil", json!(at(40))), approval(), approve),
    ];
    for (name, parent, child, expected) in cases {
        let rows = rows(vec![thread("p", parent), thread("child", child)]);
        assert_eq!(place(&rows, "p"), expected, "{name}");
    }

    let nested = rows(vec![
        thread("p", idle()),
        thread(
            "middle",
            active("running", json!({ "lineage": child_of("p") })),
        ),
        thread("leaf", with(approval(), "lineage", child_of("middle"))),
    ]);
    assert_eq!(place(&nested, "p"), approve, "permission two levels down");
}

#[test]
fn order_recent_limit_and_counts() {
    let shell_rows = rows(vec![
        thread("recent-old", ended("completed", 3, json!({}))),
        thread("recent-new", ended("completed", 5, json!({}))),
        thread("recent-mid", ended("completed", 4, json!({}))),
        thread(
            "working",
            active("running", json!({ "latestUserMessageAt": at(29) })),
        ),
        thread("done-old", ended("completed", 20, json!({}))),
        thread("done-new", ended("completed", 22, json!({}))),
        thread(
            "woke",
            json!({ "snoozedUntil": at(29), "updatedAt": at(28) }),
        ),
        thread(
            "approval",
            json!({ "pendingRuntimeRequest": asks("command", 1) }),
        ),
    ]);
    let ids: Vec<_> = shell_rows.iter().map(|row| &*row.id).collect();
    assert_eq!(
        ids,
        [
            "approval",
            "woke",
            "done-new",
            "done-old",
            "working",
            "recent-new",
            "recent-mid"
        ]
    );
}

#[test]
fn json_matches_the_panel_contract() {
    let shell = Shell {
        environment_id: "env".into(),
        projects: [(
            "p".into(),
            Project {
                id: "p".into(),
                title: "Shop".into(),
            },
        )]
        .into(),
        threads: [
            thread("a", ended("completed", 20, json!({}))),
            thread("b", ended("completed", 5, json!({}))),
        ]
        .map(|thread| serde_json::from_value(thread).unwrap())
        .map(|thread: Thread| (thread.id.clone(), thread))
        .into(),
    };
    assert_eq!(
        serde_json::to_value(panel_state(&shell, at(30).parse().unwrap())).unwrap(),
        json!({
            "kind": "live",
            "rows": [
                { "id": "a", "environmentId": "env", "title": "a", "project": "Shop",
                  "status": "done", "section": "done", "finishedAt": "2026-12-24T12:20:00Z" },
                { "id": "b", "environmentId": "env", "title": "b", "project": "Shop",
                  "status": "done", "section": "recent", "finishedAt": "2026-12-24T12:05:00Z" },
            ],
            "counts": { "attention": 0, "done": 1, "working": 0 },
        })
    );
    let error = PanelState::Error {
        reason: crate::ErrorReason::NoCli,
    };
    assert_eq!(
        serde_json::to_value(error).unwrap(),
        json!({ "kind": "error", "reason": "no-cli" })
    );
}
