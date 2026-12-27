import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { THEME_PALETTES } from "@/lib/theme-palette";

export function DialogFixture() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button">Delete transaction</button>
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Remove PETR4 transaction?</DialogTitle>
          <DialogDescription>
            This permanently removes 10 shares traded on 2025-01-15.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <button type="button">Cancel</button>
          </DialogClose>
          <button type="button">Remove transaction</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TableFixture() {
  return (
    <Table>
      <TableCaption>Current portfolio positions</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">Ticker</TableHead>
          <TableHead scope="col">Quantity</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell>PETR4</TableCell>
          <TableCell>10</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  );
}

export function MenuFixture() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button">Transaction actions</button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>Edit transaction</DropdownMenuItem>
        <DropdownMenuItem variant="destructive">
          Delete transaction
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function FinancialLabelsFixture() {
  return (
    <main>
      {THEME_PALETTES.map(({ id }) =>
        ["light", "dark"].map((scheme) => (
          <div
            key={`${id}-${scheme}`}
            className={scheme}
            data-theme-palette={id}
            data-scheme={scheme}
          >
            {["bg-background", "bg-card", "bg-muted"].map((surface) => (
              <p className={`${surface} text-xs`} key={surface}>
                <span className="text-gain">+3%</span>{" "}
                <span className="text-loss">−5%</span>{" "}
                <span className="text-caution">Manual price</span>
              </p>
            ))}
          </div>
        )),
      )}
    </main>
  );
}
