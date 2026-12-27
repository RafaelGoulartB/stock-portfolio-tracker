import { I18nProvider } from "@lingui/react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { DocumentationDialog } from "@/components/documentation-dialog";
import { type AppLocale, activateLocale, i18n } from "@/i18n";

export function DocumentationFixture({
  path = "goals",
  locale = "en",
}: {
  path?: "goals" | "performance";
  locale?: AppLocale;
}) {
  const [ready, setReady] = useState(false);
  const [router] = useState(() => {
    const root = createRootRoute();
    const route = createRoute({
      getParentRoute: () => root,
      path,
      component: DocumentationDialog,
    });
    return createRouter({
      routeTree: root.addChildren([route]),
      history: createMemoryHistory({ initialEntries: [`/${path}`] }),
    });
  });
  useEffect(() => {
    void activateLocale(locale).then(() => setReady(true));
  }, [locale]);
  if (!ready) return null;
  return (
    <I18nProvider i18n={i18n}>
      <RouterProvider router={router} />
    </I18nProvider>
  );
}
