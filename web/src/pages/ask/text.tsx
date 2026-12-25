import { Fragment, memo, type ReactNode } from "react";
import { Link } from "wouter";
import { type Block, blocks, type Inline } from "./md";

/** Text of the model. It is untrusted: elements are made one by one, nothing is taken as HTML */
export const Text = memo(function Text({ text, open, onLink }: { text: string; open?: boolean; onLink: () => void }) {
  return (
    <div className="ait">
      {blocks(text, open).map((one, i) => (
        <Part key={i} one={one} onLink={onLink} />
      ))}
    </div>
  );
});

function Part({ one, onLink }: { one: Block; onLink: () => void }) {
  const line = (list: Inline[]) => <Words list={list} onLink={onLink} />;
  switch (one.t) {
    case "p":
      return <p className="whitespace-pre-line">{line(one.in)}</p>;
    case "h":
      return <h3>{line(one.in)}</h3>;
    case "code":
      return <pre tabIndex={0}>{one.text}</pre>;
    case "ul":
    case "ol": {
      const List = one.t;
      return (
        <List>
          {one.rows.map((row, i) => (
            <li key={i} value={row.n} style={{ listStyleType: row.n === undefined ? "disc" : "decimal", marginLeft: row.deep * 16 }}>
              {line(row.in)}
            </li>
          ))}
        </List>
      );
    }
    case "table":
      return (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Table">
          <table>
            <thead>
              <tr>
                {one.head.map((cell, i) => (
                  <th key={i} scope="col">
                    {line(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {one.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, n) => (
                    <td key={n}>{line(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

function Words({ list, onLink }: { list: Inline[]; onLink: () => void }): ReactNode {
  return list.map((one, i) => {
    switch (one.t) {
      case "text":
        return <Fragment key={i}>{one.text}</Fragment>;
      case "code":
        return <code key={i}>{one.text}</code>;
      case "b":
        return (
          <strong key={i}>
            <Words list={one.in} onLink={onLink} />
          </strong>
        );
      case "i":
        return (
          <em key={i}>
            <Words list={one.in} onLink={onLink} />
          </em>
        );
      case "a":
        return (
          <Link key={i} href={one.to} title={one.to} onClick={onLink}>
            <Words list={one.in} onLink={onLink} />
          </Link>
        );
    }
  });
}
