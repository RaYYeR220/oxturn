import { notFound } from "next/navigation";
import { TableRoom } from "./view";

export async function generateMetadata({ params }: PageProps<"/table/[id]">) {
  const { id } = await params;
  return { title: `Table ${id}` };
}

export default async function TablePage({ params }: PageProps<"/table/[id]">) {
  const { id } = await params;
  const n = Number(id);
  if (!Number.isInteger(n) || n < 0) notFound();
  return <TableRoom id={n} />;
}
