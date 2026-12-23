/* oxlint-disable t3code/no-untranslated-copy -- The copy is English only: T3 Code's catalogs do not cover it. */
import { CopyIcon, PinIcon, PinOffIcon, SettingsIcon, SquarePenIcon } from "lucide-react";
import { useGT } from "gt-react";

import { Menu, MenuItem, MenuItemLabel, MenuPopup, MenuSeparator } from "~/components/ui/menu";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { StatusRows } from "./GlowTile";
import type { StatusCount } from "./statusEntries";

export interface ProjectMenuActions {
  readonly newThread: (project: SidebarProjectSnapshot) => void;
  readonly copyPath: (project: SidebarProjectSnapshot) => void;
  readonly canPin: (project: SidebarProjectSnapshot) => boolean;
  readonly setPinned: (project: SidebarProjectSnapshot, pinned: boolean) => void;
}

/** What a right click on a project opens: its status counts, then the actions of a project folder. */
export function ProjectMenu(props: {
  readonly project: SidebarProjectSnapshot;
  readonly name: string;
  readonly statuses: readonly StatusCount[];
  readonly position: { readonly x: number; readonly y: number };
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly actions: ProjectMenuActions;
  readonly onOpenSettings: (project: SidebarProjectSnapshot) => void;
}) {
  const gt = useGT();
  const { project, statuses, position, actions } = props;
  return (
    <Menu open={props.open} onOpenChange={props.onOpenChange}>
      <MenuPopup
        align="start"
        sideOffset={2}
        className="w-52"
        anchor={{ getBoundingClientRect: () => new DOMRect(position.x, position.y, 0, 0) }}
      >
        <div className="flex flex-col gap-1 px-2 py-1.5 text-xs">
          <span className="truncate font-medium text-foreground">{props.name}</span>
          {statuses.length > 0 ? (
            <StatusRows statuses={statuses} />
          ) : (
            <span className="text-muted-foreground">Nothing in progress</span>
          )}
        </div>
        <MenuSeparator />
        <MenuItem onClick={() => actions.newThread(project)}>
          <SquarePenIcon aria-hidden />
          <MenuItemLabel>{gt`New thread`}</MenuItemLabel>
        </MenuItem>
        <MenuItem onClick={() => actions.copyPath(project)}>
          <CopyIcon aria-hidden />
          <MenuItemLabel>{gt`Copy path`}</MenuItemLabel>
        </MenuItem>
        {actions.canPin(project) ? (
          <MenuItem onClick={() => actions.setPinned(project, !project.pinned)}>
            {project.pinned ? <PinOffIcon aria-hidden /> : <PinIcon aria-hidden />}
            <MenuItemLabel>{project.pinned ? gt`Unpin project` : gt`Pin project`}</MenuItemLabel>
          </MenuItem>
        ) : null}
        <MenuItem onClick={() => props.onOpenSettings(project)}>
          <SettingsIcon aria-hidden />
          <MenuItemLabel>{gt`Project settings`}</MenuItemLabel>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
