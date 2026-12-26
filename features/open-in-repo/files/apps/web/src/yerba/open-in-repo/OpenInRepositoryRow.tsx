import type { RepositoryIdentity } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";

import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LABEL_CLASS,
  THREAD_DETAILS_PANEL_ROW_CLASS,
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
      className={cn(
        "flex items-center border no-underline outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        THREAD_DETAILS_PANEL_ROW_CLASS,
      )}
      href={url}
      target="_blank"
      rel="noopener noreferrer"
    >
      <Icon className={cn(THREAD_DETAILS_PANEL_ICON_CLASS, "text-muted-foreground")} />
      <span className={cn("min-w-0 truncate", THREAD_DETAILS_PANEL_LABEL_CLASS)}>{label}</span>
    </a>
  );
}
