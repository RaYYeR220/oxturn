import { notFound } from "next/navigation";
import { VerifyNight } from "./view";

export async function generateMetadata({ params }: PageProps<"/verify/[id]">) {
  const { id } = await params;
  return { title: `Verify table ${id}` };
}

export default async function VerifyNightPage({ params }: PageProps<"/verify/[id]">) {
  const { id } = await params;
  const n = Number(id);
  if (!Number.isInteger(n) || n < 0) notFound();
  return <VerifyNight id={n} />;
}
