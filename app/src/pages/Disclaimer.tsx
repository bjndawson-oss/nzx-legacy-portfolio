// FR-8.1: shown on first run (must acknowledge) and in every page footer.
export const DISCLAIMER_TEXT =
  "Personal research and record-keeping tool. Not financial advice. It never recommends buying or selling, and never trades.";

const KEY = "nzxlp.disclaimer.v1";

export function hasAcknowledged(): boolean {
  try {
    return localStorage.getItem(KEY) === "yes";
  } catch {
    return false;
  }
}

export function Disclaimer({ onAccept }: { onAccept: () => void }) {
  const accept = () => {
    try {
      localStorage.setItem(KEY, "yes");
    } catch {
      // Browser storage unavailable: you'll simply see this again next time.
    }
    onAccept();
  };
  return (
    <section className="card narrow">
      <h2>Before you start</h2>
      <p>
        NZX Legacy Portfolio is a personal research and record-keeping tool. It is <strong>not financial advice</strong> and
        does not recommend buying or selling any investment.
      </p>
      <p>
        Scores rank companies only by criteria <em>you</em> choose and may be based on incomplete or delayed data. Always check
        figures against your broker.
      </p>
      <p>Your data stays in a folder you choose on your own computer or USB drive. Nothing is uploaded.</p>
      <button className="primary" onClick={accept}>
        I understand
      </button>
    </section>
  );
}
