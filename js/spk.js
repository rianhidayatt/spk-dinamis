// Mesin perhitungan murni Metode SAW (Simple Additive Weighting)
window.calculateSAW = function calculateSAW(criteria, alternatives, scores) {
  const warnings = [];
  const totalRawWeight = criteria.reduce((sum, c) => sum + Math.max(0, Number(c.weight) || 0), 0);

  if (criteria.length === 0 || alternatives.length === 0) {
    return {
      totalRawWeight,
      normalizedWeights: {},
      ranked: [],
      warnings: ['Tambahkan minimal 1 kriteria dan 1 alternatif untuk mulai menghitung.']
    };
  }

  if (totalRawWeight === 0) {
    warnings.push('Total nilai slider masih 0. Geser minimal satu slider kriteria agar peringkat dapat dihitung.');
  }

  // Normalisasi bobot otomatis agar jumlah efektif selalu = 1 (100%)
  const normalizedWeights = {};
  criteria.forEach((c) => {
    const w = Math.max(0, Number(c.weight) || 0);
    normalizedWeights[c.id] = totalRawWeight > 0 ? w / totalRawWeight : 0;
  });

  // Cari nilai Max / Min per kriteria
  const extremos = {};
  criteria.forEach((c) => {
    const vals = alternatives.map((a) => Number(scores[a.id]?.[c.id]));
    const validNums = vals.filter((v) => Number.isFinite(v));

    if (c.type === 'benefit') {
      const nonNeg = validNums.filter((v) => v >= 0);
      extremos[c.id] = nonNeg.length > 0 ? Math.max(...nonNeg) : 0;
    } else {
      const positives = validNums.filter((v) => v > 0);
      extremos[c.id] = positives.length > 0 ? Math.min(...positives) : 0;
      if (vals.some((v) => !Number.isFinite(v) || v <= 0)) {
        warnings.push(`Kriteria Cost "${c.name}" memiliki nilai 0 atau kosong (dianggap skor 0 agar tidak error pembagian nol).`);
      }
    }
  });

  // Hitung matriks normalisasi R dan kontribusi berbobot (w_j * r_ij)
  const rows = alternatives.map((alt) => {
    const normalized = {};
    const weighted = {};
    let totalScore = 0;

    criteria.forEach((c) => {
      const rawVal = Number(scores[alt.id]?.[c.id]);
      let r = 0;

      if (Number.isFinite(rawVal) && rawVal > 0 && extremos[c.id] > 0) {
        if (c.type === 'benefit') {
          r = rawVal / extremos[c.id];
        } else {
          r = extremos[c.id] / rawVal;
        }
      }

      const wScore = r * normalizedWeights[c.id];
      normalized[c.id] = r;
      weighted[c.id] = wScore;
      totalScore += wScore;
    });

    return {
      altId: alt.id,
      name: alt.name || 'Tanpa Nama',
      normalized,
      weighted,
      totalScore
    };
  });

  rows.sort((a, b) => b.totalScore - a.totalScore);
  rows.forEach((row, idx) => {
    row.rank = idx + 1;
  });

  return {
    totalRawWeight,
    normalizedWeights,
    ranked: rows,
    warnings
  };
};