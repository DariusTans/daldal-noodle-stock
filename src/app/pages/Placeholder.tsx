/** Stand-in for routes whose pages are built in later tasks. */
export function Placeholder({ title }: { title: string }) {
  return (
    <section>
      <h1 className="text-2xl font-semibold">{title}</h1>
    </section>
  );
}
