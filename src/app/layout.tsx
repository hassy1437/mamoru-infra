import type { Metadata, Viewport } from "next";
import "./globals.css";
import { createClient } from "@/lib/supabase/server";
import { AuthProvider } from "@/components/auth-provider";
import { ServiceWorkerRegistrar } from "@/components/sw-registrar";
import { DeviceCopiesKeeper } from "@/components/device-copies-keeper";
import { OfflineIndicator } from "@/components/offline-indicator";
import { Toaster } from "@/components/ui/toaster";
import NavigationProgress from "@/components/navigation-progress";
import PdfPreviewHost from "@/components/pdf-preview-host";
import AppHeader from "@/components/app-header";
import { Suspense } from "react";

export const metadata: Metadata = {
  // ★SNS 用画像（opengraph-image・twitter-image）の URL の基準（2026-10-22）。
  //   無いとビルドが「metadataBase が無い」と警告し、Vercel が補った値に頼ることになる。
  //   プレビュー環境でも本番の画像を指すが、SNS 用なのでそれでよい。
  metadataBase: new URL("https://app.mamoruinfra.com"),
  title: "マモルインフラ — 消防設備点検の報告書作成を効率化",
  description: "スマホで入力するだけで、消防設備点検結果報告書のPDFをその場で自動生成。消火器・屋内消火栓・スプリンクラー等7設備に対応。インストール不要・無料で利用可能。",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "マモルインフラ",
  },
};

// アプリはライトモード固定。colorScheme: 'light' で OS のダーク配色を拾わない。
// themeColor は metadata から viewport export へ移設（Next の警告も解消）。
export const viewport: Viewport = {
  themeColor: "#1f4d3a",
  colorScheme: "light",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  let user = null;
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    user = data.user;
  } catch {
    // Auth failure should not crash the entire app.
    // Middleware handles route protection independently.
  }

  return (
    <html lang="ja">
      <body
        className="antialiased"
      >
        <AuthProvider initialUser={user}>
          <Toaster />
          <OfflineIndicator />
          <ServiceWorkerRegistrar />
          <DeviceCopiesKeeper />
          {/* 画面を移るときの「読み込み中」（録音 102）。useSearchParams を使うので Suspense で包む */}
          <Suspense fallback={null}>
            <NavigationProgress />
          </Suspense>
          <AppHeader />
          {children}
          {/* 最後の余白。下に重ねて出す知らせ（output-freshness.tsx など）に、いちばん下のボタンが隠れにくいように残す（もとは右下の丸いボタンのため・2026-11-11） */}
          <div aria-hidden="true" className="h-20" />
          {/* スマホ・タブレットの PDF プレビュー（全画面・ページ全体を表示）。src/lib/pdf-preview-mode.ts */}
          <PdfPreviewHost />
        </AuthProvider>
      </body>
    </html>
  );
}
