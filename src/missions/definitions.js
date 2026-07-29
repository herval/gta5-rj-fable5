// CARIOCA — missions/definitions.js
// Mission catalog (Portuguese flavor!), taxi passenger cast, and the
// spot-assignment heuristic that places each mission at the map spot that
// makes the most narrative sense (races start near what they race around,
// deliveries start far from their destination so there is a real drive).

export const MISSION_DEFS = [
  {
    id: 'corrida_orla',
    type: 'race',
    title: 'Corrida da Orla',
    flavor: 'A rapaziada do calçadão duvida do seu carro. Mostra quem manda na orla!',
    color: 0xff8c3b,
    reward: 280,
    checkpoints: 8,
    near: 'praia',
  },
  {
    id: 'subida_morro',
    type: 'race',
    title: 'Subida do Morro',
    flavor: 'Só piloto raiz encara as curvas do morro. Segura o coração e pisa!',
    color: 0xff5e4d,
    reward: 320,
    checkpoints: 7,
    near: 'favela',
  },
  {
    id: 'entrega_quente',
    type: 'delivery',
    title: 'Entrega Quente',
    flavor: 'A marmita da Dona Zilda tem que chegar quentinha — e inteira!',
    color: 0x39e688,
    reward: 240,
    cargo: 'a marmita',
    cargoShort: 'A marmita',
    dest: 'paoDeAcucar',
    far: 'paoDeAcucar',
    fragileMsg: 'A marmita virou! Dona Zilda vai ficar uma fera.',
    lateMsg: 'A marmita esfriou no caminho... Dona Zilda não perdoa.',
  },
  {
    id: 'remedio_vovo',
    type: 'delivery',
    title: 'Remédio da Vovó',
    flavor: 'O remédio da vovó não pode atrasar. Vai voando, mas vai inteiro!',
    color: 0x2ec4b6,
    reward: 260,
    cargo: 'o remédio',
    cargoShort: 'O remédio',
    dest: 'favela',
    far: 'favela',
    fragileMsg: 'O remédio quebrou! A vovó vai ter que esperar.',
    lateMsg: 'Demorou demais — a vovó chamou outro entregador.',
  },
  {
    id: 'taxi_carioca',
    type: 'taxi',
    title: 'Táxi Carioca',
    flavor: 'Passageiro na área! Corrida suave rende gorjeta gorda.',
    color: 0xffd23b,
    reward: 190,
    requiresTaxi: true,
    near: 'praia',
  },
  {
    id: 'gringo_atrasado',
    type: 'taxi',
    title: 'Gringo Atrasado',
    flavor: 'O gringo quer ver o Cristo e o voo sai em meia hora. Pisa fundo (com carinho)!',
    color: 0xffb703,
    reward: 230,
    requiresTaxi: true,
    far: 'cristo',
    passenger: {
      name: 'Hans, o gringo',
      line: 'Cristo Redentor, por favor! Meu voo sai já já!',
      dest: 'cristo',
    },
  },
  {
    id: 'fuga_policia',
    type: 'survive',
    title: 'Fuga da Polícia',
    flavor: 'Os canas estão na sua cola. Aguenta 60 segundos sem morrer!',
    color: 0x4bb7ff,
    reward: 520,
    surviveTime: 60,
  },
];

export const PASSENGERS = [
  { name: 'Dona Marta', line: 'Maracanã, meu filho, e capricha no caminho!', dest: 'maracana' },
  { name: 'Seu Nelson', line: 'Me leva pra praia que hoje tem futevôlei!', dest: 'praia' },
  { name: 'Bia', line: 'Sobe o morro, por favor — vou visitar minha avó.', dest: 'favela' },
  { name: 'Careca', line: 'Pão de Açúcar, parceiro. Trabalho no bondinho.', dest: 'paoDeAcucar' },
  { name: 'Padre Miguel', line: 'Ao Cristo Redentor, com fé e sem pressa!', dest: 'cristo' },
  { name: 'Zeca', line: 'Estádio, chefia! O jogo já vai começar!', dest: 'maracana' },
];

/**
 * Greedy assignment: every mission def grabs its best-scoring free spot
 * (near = close to a landmark, far = far from it), then leftover spots cycle
 * through the catalog again so all ≥8 spots glow.
 *
 * @param {Array<{x:number,z:number}>} spots
 * @param {Object|null} landmarks  city.landmarks
 * @returns {Array} def per spot index
 */
export function assignMissions(spots, landmarks) {
  const result = new Array(spots.length).fill(null);
  const taken = new Set();

  const d2 = (s, lm) => {
    const dx = s.x - lm.x;
    const dz = s.z - lm.z;
    return Math.sqrt(dx * dx + dz * dz);
  };

  for (const def of MISSION_DEFS) {
    let bestI = -1;
    let bestScore = -Infinity;
    for (let i = 0; i < spots.length; i++) {
      if (taken.has(i)) continue;
      let score = Math.random() * 30;
      const lmNear = def.near && landmarks?.[def.near];
      if (lmNear && Number.isFinite(lmNear.x)) score += 1200 - d2(spots[i], lmNear);
      const lmFar = def.far && landmarks?.[def.far];
      if (lmFar && Number.isFinite(lmFar.x)) score += d2(spots[i], lmFar);
      if (score > bestScore) { bestScore = score; bestI = i; }
    }
    if (bestI >= 0) {
      result[bestI] = def;
      taken.add(bestI);
    }
  }

  let k = 0;
  for (let i = 0; i < spots.length; i++) {
    if (!result[i]) result[i] = MISSION_DEFS[k++ % MISSION_DEFS.length];
  }
  return result;
}
