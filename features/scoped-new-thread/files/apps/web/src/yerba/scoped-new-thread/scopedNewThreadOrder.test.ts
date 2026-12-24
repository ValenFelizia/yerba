import { expect, it } from "vite-plus/test";

import { splitScopedNewThreadItems } from "./scopedNewThreadOrder";

it("puts the filtered projects first and keeps the rest, No project included, in picker order", () => {
  const items = [
    { value: "new-thread-in:local:a" },
    { value: "new-thread-in:local:b" },
    { value: "new-thread-in:no-project" },
    { value: "new-thread-in:local:c" },
    { value: "new-thread-in:local:d" },
  ];
  const entries = [
    {
      projectKey: "group-a",
      targetKey: "local:a",
      pinned: true,
      isPreferred: false,
      isScratch: false,
    },
    {
      projectKey: "group-b",
      targetKey: "local:b",
      pinned: false,
      isPreferred: false,
      isScratch: false,
    },
    {
      projectKey: "group-c",
      targetKey: "local:c",
      pinned: false,
      isPreferred: false,
      isScratch: false,
    },
    {
      projectKey: "group-d",
      targetKey: "local:d",
      pinned: false,
      isPreferred: false,
      isScratch: false,
    },
  ];
  const split = splitScopedNewThreadItems({
    items,
    entries,
    scopedGroupKeys: new Set(["group-c", "group-b"]),
    valuePrefix: "new-thread-in",
    noProjectValue: "new-thread-in:no-project",
  });
  expect(split?.filtered.map((item) => item.value)).toEqual([
    "new-thread-in:local:b",
    "new-thread-in:local:c",
  ]);
  expect(split?.rest.map((item) => item.value)).toEqual([
    "new-thread-in:local:a",
    "new-thread-in:local:d",
    "new-thread-in:no-project",
  ]);
  const shown = [...(split?.filtered ?? []), ...(split?.rest ?? [])].map((item) => item.value);
  expect(new Set(shown).size).toBe(shown.length);
  expect(shown.toSorted()).toEqual(items.map((item) => item.value).toSorted());
});
