type MemberScore = { pcm: string; light: number; life: number };

export default function StelliFragBoard({ members }: { members: MemberScore[] }) {
  return <div className="settings-grid">
    {([['light', 'StelliLight'], ['life', 'StelliLife']] as const).map(([type, title]) => {
      const ranking = [...members].sort((a, b) => b[type] - a[type] || a.pcm.localeCompare(b.pcm));
      let rank = 0;
      return <section className="panel" key={type}>
        <h2>{title} StelliFragBoard</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th scope="col">Rank</th><th scope="col">PCM</th><th scope="col">StelliFrag</th></tr></thead>
            <tbody>{ranking.map((member, index) => {
              if (index === 0 || member[type] !== ranking[index - 1][type]) rank = index + 1;
              return <tr key={member.pcm}><td>{rank}</td><th scope="row">{member.pcm}</th><td>{member[type].toLocaleString()}</td></tr>;
            })}</tbody>
          </table>
        </div>
      </section>;
    })}
  </div>;
}
