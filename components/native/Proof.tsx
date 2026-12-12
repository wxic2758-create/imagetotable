'use client';

import { useState } from 'react';
import { ArrowRight, ScanLine } from 'lucide-react';

const checks = [
  {
    id: 'A2',
    label: 'Keep 0042',
    explanation: 'Excel can turn a product code into 42. Download XLSX to keep all four digits.',
    x: 3,
    y: 30,
    w: 15,
  },
  {
    id: 'D3',
    label: 'Spot a blank',
    explanation: 'Nothing was recorded here. Check the gap before treating it as a delivery of zero.',
    x: 76,
    y: 50,
    w: 21,
  },
  {
    id: 'C3',
    label: 'Trace a value',
    explanation:
      'The order was for 08 units. The source highlight tells you which column the number came from.',
    x: 58,
    y: 50,
    w: 18,
  },
];

export default function Proof() {
  const [selected, setSelected] = useState(0);
  const item = checks[selected];
  return (
    <section className="proof" aria-labelledby="proofTitle">
      <div>
        <h2 id="proofTitle">Check the details that change the answer</h2>
        <div className="proofPicks">
          {checks.map(({ id, label }, i) => (
            <button key={id} aria-pressed={selected === i} onClick={() => setSelected(i)}>
              {label}
            </button>
          ))}
        </div>
        <p aria-live="polite">{item.explanation}</p>
        <a href="/image-to-excel/">
          See how to keep leading zeros <ArrowRight />
        </a>
      </div>
      <figure>
        <figcaption>
          <ScanLine /> Inventory screenshot <strong>{item.id}</strong>
        </figcaption>
        <div>
          <img
            src="/samples/inventory.png"
            width="1000"
            height="350"
            loading="lazy"
            alt="Inventory with code 0042 and an empty Received field beside 08 units ordered"
          />
          <i style={{ left: item.x + '%', top: item.y + '%', width: item.w + '%' }} />
        </div>
      </figure>
    </section>
  );
}
