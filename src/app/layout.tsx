import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "./globals.css";
import { createClient } from "@/lib/supabase/server";
import { AuthProvider } from "@/components/auth-provider";
import { ServiceWorkerRegistrar } from "@/components/sw-registrar";
import { DeviceCopiesKeeper } from "@/components/device-copies-keeper";
import { OfflineIndicator } from "@/components/offline-indicator";
import { Toaster } from "@/components/ui/toaster";
import ChatbotHint from "@/components/chatbot-hint";
import ChatbotPrivacyNotice from "@/components/chatbot-privacy-notice";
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
          {/* ★右下の相談の丸いボタンに、画面の一番下の文やボタンが隠れないよう、最後に余白を足す（2026-11-11） */}
          <div aria-hidden="true" className="h-20" />
          {/* スマホ・タブレットの PDF プレビュー（全画面・ページ全体を表示）。src/lib/pdf-preview-mode.ts */}
          <PdfPreviewHost />
        </AuthProvider>
        <ChatbotHint />
        {/* ★チャットを開いたら「個人の情報は入力しない」を出す（外部の Dify へ送られる・P3） */}
        <ChatbotPrivacyNotice />
        <Script id="dify-chatbot-config" strategy="afterInteractive">
          {`window.difyChatbotConfig = { token: 'bvhfapiUdU8yqQmc' }`}
        </Script>
        <Script
          src="https://udify.app/embed.min.js"
          id="bvhfapiUdU8yqQmc"
          strategy="afterInteractive"
        />
        <style
          dangerouslySetInnerHTML={{
            __html: `
              @keyframes mamoru-chatbot-pulse {
                0%, 100% {
                  box-shadow: 0 4px 12px rgba(31, 77, 58, 0.35);
                }
                50% {
                  box-shadow: 0 4px 24px rgba(31, 77, 58, 0.65), 0 0 0 10px rgba(31, 77, 58, 0.12);
                }
              }
              #dify-chatbot-bubble-button {
                background-color: #1f4d3a !important;
                animation: mamoru-chatbot-pulse 2.5s ease-in-out infinite;
                /* embed.min.js のデフォルト位置に依存せず明示固定 (iOS Safari のロード遅延フラッシュ対策) */
                position: fixed !important;
                bottom: calc(max(1rem, env(safe-area-inset-bottom, 1rem)) + var(--mamoru-bottom-bar, 0px)) !important;
                right: max(1rem, env(safe-area-inset-right, 1rem)) !important;
                top: auto !important;
                left: auto !important;
              }
              #dify-chatbot-bubble-window {
                position: fixed !important;
                top: auto !important;
                bottom: calc(5rem + var(--mamoru-bottom-bar, 0px)) !important;
                right: 1rem !important;
                left: auto !important;
                /* 拡大時の inline style (min-width:24rem; width:48%; min-height:43.75rem; height:88%) を !important で上書き。
                   embed.min.js の style.cssText には !important がないため CSS rule が勝つ。
                   結果: 拡大ボタンを押しても見た目が変わらず、画面上部に張り付く問題が起きない。 */
                width: min(24rem, calc(100vw - 2rem)) !important;
                height: min(43.75rem, calc(100vh - 6rem)) !important;
                min-width: unset !important;
                min-height: unset !important;
                max-width: calc(100vw - 2rem) !important;
                max-height: 65vh !important;
                border-radius: 1rem !important;
                box-shadow: 0 8px 32px rgba(0,0,0,0.12) !important;
              }
              @media (min-width: 640px) {
                #dify-chatbot-bubble-window {
                  width: 24rem !important;
                  height: 40rem !important;
                  max-height: 40rem !important;
                }
              }
              /* PDF のプレビュー（全画面）を開いている間はチャットを隠す（src/components/pdf-preview-host.tsx） */
              body.pdf-preview-open #dify-chatbot-bubble-button,
              body.pdf-preview-open #dify-chatbot-bubble-window {
                display: none !important;
              }
              /* 「保存しました」の知らせ（src/components/save-notice.tsx）と、結果出力の知らせ（output-freshness.tsx）が出ている間は、丸いボタンを隠す（知らせのボタンに重なる） */
              body.save-notice-open #dify-chatbot-bubble-button {
                visibility: hidden !important;
              }
              @media (prefers-reduced-motion: reduce) {
                #dify-chatbot-bubble-button {
                  animation: none;
                }
              }
            `,
          }}
        />
      </body>
    </html>
  );
}
