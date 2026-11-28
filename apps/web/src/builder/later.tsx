export function LaterPage({ title, body }: { title: string; body: string }) {
  return (
    <section className="page narrow">
      <h1>{title}</h1>
      <p>{body}</p>
    </section>
  );
}
