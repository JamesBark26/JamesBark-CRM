import type { Metadata } from "next";
import { BookingForm } from "./booking-form";

export const metadata: Metadata = {
  title: "Reservar cita",
  robots: { index: false, follow: false },
};

export default async function ReservarPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return (
    <main className="min-h-screen bg-muted/40 px-4 py-8">
      <div className="mx-auto max-w-lg">
        <BookingForm slug={slug} />
      </div>
    </main>
  );
}
