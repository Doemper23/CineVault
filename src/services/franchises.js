// Összetartozó filmek a Téka polcain. A folytatásokat a TMDb gyűjteménye adja (film.collection); itt csak az van,
// amit a TMDb több gyűjteményre bont vagy gyűjtemény nélkül hagy. [TMDb-gyűjtemények], [gyűjtemény nélküli filmek]
// shortcut: kézi lista; ha egy új mellékszál külön polcra kerül, ide kell felvenni
const GROUPS = [
  [[86311, 131292, 131296, 131295, 284433, 422834, 618529, 529892, 623911], [1724, 497698, 524434, 566525, 774752, 986056, 76535, 119569, 211387, 253980]], // Marvel-moziuniverzum
  [[556, 125574, 531241, 573436, 558216], [526896]], // Pókember, Venom
  [[748, 453993, 448150], [340102]], // X-Men, Farkas, Deadpool
  [[9744], [166424, 617126]], // Fantasztikus négyes
  [[120794, 263, 948485, 421904, 248534, 1737864, 1313822, 987044], [382322, 69735]], // Batman, Joker
  [[8537, 1540907], [624479, 1452, 1081003, 56590, 103269]], // Superman, Supergirl
  [[209131, 468552, 531242, 573693, 724848], [141052, 791373, 495764, 436270, 565770, 298618]], // DC-moziuniverzum
  [[256287, 290933], [30061, 76589, 43641]], // DC-rajzfilmek
  [[10], [330459, 348350, 12180]], // Star Wars
  [[115575, 115570, 151], []], // Star Trek
  [[119, 121938], []], // Középfölde
  [[1241, 435259], []], // Harry Potter, Legendás állatok
  [[131635, 1701563], []], // Az éhezők viadala
  [[8091, 135416, 1434946, 115762, 399], [1376434]], // Alien, Predator
  [[535313, 1539140, 1767969, 1474814], [929, 254]], // Godzilla, King Kong
  [[173710, 1709], [869]], // A majmok bolygója
  [[8650], [424783, 698687]], // Transformers
  [[2344], [55931]], // Mátrix
  [[2980], [43074]], // Szellemirtók
  [[9743], [1248]], // Hannibal
  [[1575, 553717], []], // Rocky, Creed
  [[313086, 402074, 968052], []], // Démonok között, Annabelle, Az apáca
  [[8581, 9735], []], // Freddy, Jason
  [[182813, 726870, 1339176], [2293, 2255, 1832]], // Kevin Smith: Jay és Néma Bob
  [[2150, 94602], []], // Shrek, Csizmás
  [[86066, 544669], []], // Gru, Minyonok
  [[10194], [718789]], // Toy Story, Lightyear
  [[325470], [324849, 274862]], // LEGO
  [[404609], [541671]], // John Wick, Ballerina
  [[575987, 24761], []], // A tetovált lány
  [[], [7191, 333371, 384521]], // Cloverfield
  [[], [9741, 381288, 450465]], // Sebezhetetlen, Széttörve, Üveg
  [[], [9870, 32823]], // Lepattintva, Felhangolva
  [[86027], [420817]], // Aladdin
  [[87236], [337401]], // Mulan
  [[97459], [278927]], // A dzsungel könyve
];
const byCollection = new Map(GROUPS.flatMap(([ids], i) => ids.map((id) => [id, `f${i}`])));
const byFilm = new Map(GROUPS.flatMap(([, ids], i) => ids.map((id) => [id, `f${i}`])));

export const franchiseOf = (f) => (!f.tv && byFilm.get(f.tmdb_id)) || byCollection.get(f.collection) || (f.collection ? `c${f.collection}` : null);
