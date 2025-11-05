import VoiceStudio from "@/components/VoiceStudio";

export default function Home() {
  return (
    <main className="relative mx-auto flex min-h-screen max-w-5xl flex-col gap-12 px-6 pb-16 pt-20">
      <header className="space-y-4 text-center md:text-left">
        <p className="inline-flex items-center gap-2 self-center rounded-full border border-blue-500/40 bg-blue-500/10 px-4 py-1 text-xs font-medium uppercase tracking-[0.2em] text-blue-200">
          VoxSort Studio
        </p>
        <h1 className="text-balance text-4xl font-semibold leading-tight text-blue-200 md:text-5xl">
          Capture, convert, and understand every voice
        </h1>
        <p className="max-w-2xl text-balance text-base text-slate-300 md:text-lg">
          Record quick voice notes, automatically generate downloadable audio
          files, and let our signal analysis categorize each speaker by vocal
          profile. Designed for mobile-first journaling and lightweight voice
          research.
        </p>
      </header>
      <VoiceStudio />
    </main>
  );
}
