import { Trans } from "@lingui/react/macro";
import { Link, type LinkProps, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  ArrowLeftRight,
  Calculator,
  CalendarDays,
  Check,
  ChevronDown,
  Coins,
  Flag,
  GraduationCap,
  Landmark,
  LayoutDashboard,
  type LucideIcon,
  Menu,
  PieChart,
  ScanSearch,
  ShieldAlert,
  TableProperties,
  Tags,
  Target,
  TrendingUp,
  Wallet,
} from "lucide-react";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

type NavItem = {
  to: NonNullable<LinkProps["to"]>;
  icon: LucideIcon;
  label: ReactNode;
};

type NavGroup = {
  id: string;
  icon: LucideIcon;
  label: ReactNode;
  items: NavItem[];
};

/** The daily workflow, always one tap away. */
const PRIMARY_ITEMS: NavItem[] = [
  {
    to: "/overview",
    icon: LayoutDashboard,
    label: <Trans id="nav.overview">Overview</Trans>,
  },
  {
    to: "/contribute",
    icon: Calculator,
    label: <Trans id="nav.contribute">Contribute</Trans>,
  },
  {
    to: "/allocation",
    icon: Target,
    label: <Trans id="nav.allocation">Allocation</Trans>,
  },
  {
    to: "/reviews",
    icon: GraduationCap,
    label: <Trans id="nav.reviews">Reviews</Trans>,
  },
];

/** Secondary sections shown after the primary links. */
const NAV_GROUPS: NavGroup[] = [
  {
    id: "portfolio",
    icon: Wallet,
    label: <Trans id="nav.portfolio">Portfolio</Trans>,
    items: [
      {
        to: "/positions",
        icon: PieChart,
        label: <Trans id="nav.positions">Positions</Trans>,
      },
      {
        to: "/detailed-positions",
        icon: TableProperties,
        label: <Trans id="nav.detailedPositions">Detailed positions</Trans>,
      },
      {
        to: "/transactions",
        icon: ArrowLeftRight,
        label: <Trans id="nav.transactions">Transactions</Trans>,
      },
      {
        to: "/categories",
        icon: Tags,
        label: <Trans id="nav.categories">My categories</Trans>,
      },
    ],
  },
  {
    id: "analysis",
    icon: TrendingUp,
    label: <Trans id="nav.analysis">Analysis</Trans>,
    items: [
      {
        to: "/daily",
        icon: Activity,
        label: <Trans id="nav.daily">Daily</Trans>,
      },
      {
        to: "/performance",
        icon: TrendingUp,
        label: <Trans id="nav.performance">Performance</Trans>,
      },
      {
        to: "/risk",
        icon: ShieldAlert,
        label: <Trans id="nav.risk">Risk</Trans>,
      },
      {
        to: "/deep-finder",
        icon: ScanSearch,
        label: <Trans id="nav.deepFinder">Deep Finder</Trans>,
      },
      {
        to: "/goals",
        icon: Flag,
        label: <Trans id="nav.goals">Goals</Trans>,
      },
    ],
  },
  {
    id: "income",
    icon: Coins,
    label: <Trans id="nav.incomeAndTax">Income & tax</Trans>,
    items: [
      {
        to: "/dividends",
        icon: CalendarDays,
        label: <Trans id="nav.dividends">Income</Trans>,
      },
      {
        to: "/income-tax",
        icon: Landmark,
        label: <Trans id="nav.incomeTax">Income tax</Trans>,
      },
    ],
  },
];

// Below `lg` the nav is a tab bar (icon over label) whose last tab opens every
// secondary section; from `lg` it becomes an inline row in the header, where
// labels alone have to fit beside the brand and the account buttons.
const NAV_ITEM_CLASS =
  "flex min-w-0 shrink-0 flex-col items-center justify-center gap-1 rounded-md px-0.5 py-1.5 text-xs font-medium text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring sm:px-1 lg:flex-row lg:gap-1.5 lg:px-2 lg:py-2 lg:text-sm xl:px-3";

function isActivePath(pathname: string, to: string): boolean {
  return pathname === to || pathname.startsWith(`${to}/`);
}

/**
 * One menu of secondary links. A single group shows only its items; several
 * groups are told apart by their headings.
 */
function NavMenu({
  icon: Icon,
  label,
  groups,
  pathname,
  className,
}: {
  icon: LucideIcon;
  label: ReactNode;
  groups: NavGroup[];
  pathname: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const openedByPointer = useRef(false);
  const active = groups.some((group) =>
    group.items.some((item) => isActivePath(pathname, item.to)),
  );

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          onPointerDown={() => {
            openedByPointer.current = true;
          }}
          onKeyDown={() => {
            openedByPointer.current = false;
          }}
          className={cn(
            NAV_ITEM_CLASS,
            (active || open) && "bg-accent text-accent-foreground",
            className,
          )}
        >
          <Icon className="size-4 lg:hidden" aria-hidden="true" />
          <span className="max-w-full truncate">{label}</span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "hidden size-3.5 transition-transform duration-200 motion-reduce:transition-none lg:block",
              open && "rotate-180",
            )}
          />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-56"
        onKeyDown={() => {
          openedByPointer.current = false;
        }}
        // Radix returns focus to the trigger on close, which leaves a focus
        // ring behind after a mouse click; keyboard users still get it back.
        onCloseAutoFocus={(event) => {
          if (openedByPointer.current) {
            event.preventDefault();
          }
        }}
      >
        {groups.map((group) => (
          <DropdownMenuGroup key={group.id}>
            {groups.length > 1 ? (
              <DropdownMenuLabel className="text-xs text-muted-foreground">
                {group.label}
              </DropdownMenuLabel>
            ) : null}
            {group.items.map((item) => {
              const itemActive = isActivePath(pathname, item.to);

              return (
                <DropdownMenuItem
                  key={item.to}
                  asChild
                  className={cn(itemActive && "bg-accent/60 font-medium")}
                >
                  <Link to={item.to}>
                    <item.icon
                      className={cn("size-4", itemActive && "text-primary")}
                      aria-hidden="true"
                    />
                    {item.label}
                    {itemActive ? (
                      <Check className="ml-auto size-4" aria-hidden="true" />
                    ) : null}
                  </Link>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Header navigation. The overview is the app's home and allocation is where
 * its decisions are made, so both stay direct links ahead of the separator;
 * everything else is grouped by intent.
 */
export function AppNav() {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });

  return (
    <>
      {PRIMARY_ITEMS.map((item) => {
        const active = isActivePath(pathname, item.to);

        return (
          <Link
            key={item.to}
            to={item.to}
            className={cn(
              NAV_ITEM_CLASS,
              active && "bg-accent text-accent-foreground",
            )}
          >
            <item.icon className="size-4 lg:hidden" aria-hidden="true" />
            <span className="max-w-full truncate">{item.label}</span>
          </Link>
        );
      })}
      <span
        aria-hidden="true"
        className="mx-1 hidden h-5 w-px shrink-0 bg-border lg:block"
      />
      {NAV_GROUPS.map((group) => (
        <NavMenu
          key={group.id}
          icon={group.icon}
          label={group.label}
          groups={[group]}
          pathname={pathname}
          className="hidden lg:flex"
        />
      ))}
      <NavMenu
        icon={Menu}
        label={<Trans id="nav.more">More</Trans>}
        groups={NAV_GROUPS}
        pathname={pathname}
        className="min-w-11 lg:hidden"
      />
    </>
  );
}
