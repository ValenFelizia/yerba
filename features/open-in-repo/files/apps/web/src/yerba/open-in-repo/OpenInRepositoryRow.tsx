import type { RepositoryIdentity } from "@t3tools/contracts";
import { useGT } from "gt-react";

import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LABEL_CLASS,
} from "~/components/chat/threadDetailsPanelStyles";
import { cn } from "~/lib/utils";
import { resolveRepositoryLink } from "./repositoryLink";

/** A thread details row that opens the project's repository page. Hidden without one. */
export function OpenInRepositoryRow({
  identity,
}: {
  readonly identity: RepositoryIdentity | null | undefined;
}) {
  const gt = useGT();
  const link = resolveRepositoryLink({
    identity,
    label: (providerName) => gt`Open in ${{ editor: providerName }}`,
  });
  if (link === null) return null;
  const { Icon, label, url } = link;
  return (
    <a
      className="flex h-8 min-w-0 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium text-foreground/80 no-underline outline-none hover:bg-foreground/6 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
    >
      <Icon className={cn(THREAD_DETAILS_PANEL_ICON_CLASS, "text-muted-foreground")} />
      <span className={cn("min-w-0 truncate", THREAD_DETAILS_PANEL_LABEL_CLASS)}>{label}</span>
    </a>
  );
}
