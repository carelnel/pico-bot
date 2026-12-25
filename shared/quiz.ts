// The quiz: questions by topic, each with three answers. In this file the right answer is always
// written first; the order is shuffled when a question is asked, so "B" is not always right.

export const quizTopics = [
  { key: 'animals', label: 'Animals', words: 'animal animals nature wildlife creatures pets' },
  { key: 'science', label: 'Science', words: 'science body biology chemistry physics' },
  { key: 'space', label: 'Space', words: 'space planets stars astronomy universe solar system' },
  { key: 'geography', label: 'Geography', words: 'geography world countries capitals places maps' },
  { key: 'history', label: 'History', words: 'history past olden days' },
  { key: 'food', label: 'Food', words: 'food cooking eating drink kitchen' },
  { key: 'arts', label: 'Music, books and films', words: 'music art arts books films movies painting culture songs' },
  { key: 'sport', label: 'Sport', words: 'sport sports football rugby cricket' },
  { key: 'numbers', label: 'Numbers', words: 'numbers maths math mathematics shapes counting' },
  { key: 'sa', label: 'South Africa', words: 'south africa south african mzansi' },
] as const

export type QuizTopic = (typeof quizTopics)[number]['key']

export interface BankQuestion {
  topic: QuizTopic
  ask: string
  right: string
  wrong: [string, string]
}

/** A question as it is asked: its three answers in a shuffled order. */
export interface QuizQuestion {
  ask: string
  options: [string, string, string]
  right: 0 | 1 | 2
  topic?: string
}

const q = (topic: QuizTopic, ask: string, right: string, wrong1: string, wrong2: string): BankQuestion => ({ topic, ask, right, wrong: [wrong1, wrong2] })

export const quizBank: BankQuestion[] = [
  q('animals', 'Which animal is the tallest?', 'The giraffe', 'The elephant', 'The ostrich'),
  q('animals', 'How many legs does a spider have?', 'Eight', 'Six', 'Ten'),
  q('animals', 'What do bees make?', 'Honey', 'Silk', 'Milk'),
  q('animals', 'Which bird can fly backwards?', 'The hummingbird', 'The swallow', 'The kingfisher'),
  q('animals', 'Which is the fastest land animal?', 'The cheetah', 'The lion', 'The springbok'),
  q('animals', 'What is a baby kangaroo called?', 'A joey', 'A cub', 'A kit'),
  q('animals', 'Which is the largest animal alive today?', 'The blue whale', 'The African elephant', 'The giraffe'),
  q('animals', 'How many hearts does an octopus have?', 'Three', 'One', 'Two'),
  q('animals', 'What is a group of lions called?', 'A pride', 'A pack', 'A herd'),
  q('animals', 'Which of these mammals can really fly?', 'The bat', 'The flying squirrel', 'The lemur'),
  q('animals', 'What does a caterpillar turn into?', 'A butterfly', 'A beetle', 'A dragonfly'),
  q('animals', 'Which big cat has stripes?', 'The tiger', 'The leopard', 'The cheetah'),
  q('animals', 'How many legs does an insect have?', 'Six', 'Eight', 'Four'),
  q('animals', 'Which is the largest bird in the world?', 'The ostrich', 'The eagle', 'The albatross'),

  q('science', 'Which metal is liquid at room temperature?', 'Mercury', 'Tin', 'Lead'),
  q('science', 'What is the hardest natural material?', 'Diamond', 'Granite', 'Quartz'),
  q('science', 'What gas do plants take in from the air?', 'Carbon dioxide', 'Oxygen', 'Nitrogen'),
  q('science', 'How many bones does an adult human have?', 'Two hundred and six', 'One hundred and fifty', 'Three hundred'),
  q('science', 'What is frozen water called?', 'Ice', 'Steam', 'Dew'),
  q('science', 'What does a thermometer measure?', 'Temperature', 'Pressure', 'Wind speed'),
  q('science', 'What is the boiling point of water at sea level, in Celsius?', 'One hundred', 'Ninety', 'One hundred and twenty'),
  q('science', 'What force pulls things towards the ground?', 'Gravity', 'Magnetism', 'Friction'),
  q('science', 'Which organ pumps blood around your body?', 'The heart', 'The lungs', 'The liver'),
  q('science', 'How many colours are there in a rainbow?', 'Seven', 'Five', 'Nine'),
  q('science', 'What do you call a scientist who studies the stars?', 'An astronomer', 'A geologist', 'A biologist'),
  q('science', 'Which gas do we need to breathe?', 'Oxygen', 'Helium', 'Carbon dioxide'),
  q('science', 'What is the centre of an atom called?', 'The nucleus', 'The core', 'The shell'),
  q('science', 'Which travels faster: light or sound?', 'Light', 'Sound', 'They are the same'),

  q('space', 'Which planet is closest to the sun?', 'Mercury', 'Venus', 'Mars'),
  q('space', 'What is the largest planet in our solar system?', 'Jupiter', 'Saturn', 'Neptune'),
  q('space', 'Which planet is known as the red planet?', 'Mars', 'Venus', 'Jupiter'),
  q('space', 'How many planets are there in our solar system?', 'Eight', 'Nine', 'Seven'),
  q('space', 'What is the name of our galaxy?', 'The Milky Way', 'Andromeda', 'Orion'),
  q('space', 'Who was the first person to walk on the moon?', 'Neil Armstrong', 'Buzz Aldrin', 'Yuri Gagarin'),
  q('space', 'Which planet has the biggest rings?', 'Saturn', 'Uranus', 'Mars'),
  q('space', 'What kind of thing is the sun?', 'A star', 'A planet', 'A comet'),
  q('space', 'How long does the Earth take to go once around the sun?', 'One year', 'One month', 'One day'),
  q('space', 'Which is the hottest planet?', 'Venus', 'Mercury', 'Mars'),
  q('space', 'What do we call a rock from space that lands on Earth?', 'A meteorite', 'A comet', 'A satellite'),
  q('space', 'Which planet is farthest from the sun?', 'Neptune', 'Uranus', 'Saturn'),

  q('geography', 'What is the largest ocean?', 'The Pacific', 'The Atlantic', 'The Indian'),
  q('geography', 'What is the capital of Australia?', 'Canberra', 'Sydney', 'Melbourne'),
  q('geography', 'Which is the longest river in Africa?', 'The Nile', 'The Congo', 'The Zambezi'),
  q('geography', 'How many continents are there?', 'Seven', 'Six', 'Five'),
  q('geography', 'Which ocean lies between Africa and Australia?', 'The Indian', 'The Atlantic', 'The Arctic'),
  q('geography', 'Which country has the most people?', 'India', 'The United States', 'Brazil'),
  q('geography', 'What is the capital of France?', 'Paris', 'Lyon', 'Marseille'),
  q('geography', 'What is the tallest mountain in the world?', 'Mount Everest', 'Kilimanjaro', 'Mont Blanc'),
  q('geography', 'Which is the largest hot desert?', 'The Sahara', 'The Kalahari', 'The Gobi'),
  q('geography', 'Which country is shaped like a boot?', 'Italy', 'Spain', 'Greece'),
  q('geography', 'What is the capital of Japan?', 'Tokyo', 'Kyoto', 'Osaka'),
  q('geography', 'Which is the smallest continent?', 'Australia', 'Europe', 'Antarctica'),
  q('geography', 'In which country are the pyramids of Giza?', 'Egypt', 'Mexico', 'Sudan'),
  q('geography', 'Which river flows through London?', 'The Thames', 'The Seine', 'The Danube'),
  q('geography', 'What is the capital of Kenya?', 'Nairobi', 'Mombasa', 'Kampala'),

  q('history', 'Who was the first president of the United States?', 'George Washington', 'Abraham Lincoln', 'Thomas Jefferson'),
  q('history', 'In which year did the Second World War end?', 'Nineteen forty-five', 'Nineteen thirty-nine', 'Nineteen fifty'),
  q('history', 'Which ancient people built the Colosseum?', 'The Romans', 'The Greeks', 'The Egyptians'),
  q('history', 'Who is usually credited with inventing the telephone?', 'Alexander Graham Bell', 'Thomas Edison', 'Nikola Tesla'),
  q('history', 'Which ship sank on its first voyage in nineteen twelve?', 'The Titanic', 'The Lusitania', 'The Mayflower'),
  q('history', 'Which wall came down in nineteen eighty-nine?', 'The Berlin Wall', 'The Great Wall of China', 'Hadrian\'s Wall'),
  q('history', 'Who was the first person in space?', 'Yuri Gagarin', 'Neil Armstrong', 'John Glenn'),
  q('history', 'Which queen ruled Britain for seventy years?', 'Elizabeth the Second', 'Victoria', 'Anne'),
  q('history', 'In which country did the Olympic Games begin?', 'Greece', 'Italy', 'Egypt'),
  q('history', 'Who discovered penicillin?', 'Alexander Fleming', 'Louis Pasteur', 'Marie Curie'),
  q('history', 'What did the Wright brothers build?', 'The first aeroplane', 'The first car', 'The first steam train'),
  q('history', 'Which Egyptian queen was an ally of Julius Caesar?', 'Cleopatra', 'Nefertiti', 'Hatshepsut'),

  q('food', 'What is the main ingredient of guacamole?', 'Avocado', 'Peas', 'Cucumber'),
  q('food', 'Which country does pizza come from?', 'Italy', 'Greece', 'France'),
  q('food', 'What is sushi usually wrapped in?', 'Seaweed', 'Lettuce', 'Vine leaves'),
  q('food', 'Which fruit wears its seeds on the outside?', 'The strawberry', 'The raspberry', 'The kiwi'),
  q('food', 'What is the main ingredient of bread?', 'Flour', 'Sugar', 'Butter'),
  q('food', 'Which nut is marzipan made from?', 'Almonds', 'Walnuts', 'Hazelnuts'),
  q('food', 'What is tofu made from?', 'Soya beans', 'Rice', 'Milk'),
  q('food', 'Which is the most expensive spice in the world?', 'Saffron', 'Vanilla', 'Cinnamon'),
  q('food', 'What do you get when you dry a grape?', 'A raisin', 'A prune', 'A date'),
  q('food', 'What is the main ingredient of hummus?', 'Chickpeas', 'Lentils', 'Potatoes'),
  q('food', 'Which country is famous for maple syrup?', 'Canada', 'Sweden', 'Brazil'),
  q('food', 'Which vitamin are oranges famous for?', 'Vitamin C', 'Vitamin A', 'Vitamin D'),

  q('arts', 'Who painted the Mona Lisa?', 'Leonardo da Vinci', 'Michelangelo', 'Rembrandt'),
  q('arts', 'How many strings does a violin have?', 'Four', 'Five', 'Six'),
  q('arts', 'Which instrument has eighty-eight keys?', 'The piano', 'The organ', 'The accordion'),
  q('arts', 'Who wrote Romeo and Juliet?', 'William Shakespeare', 'Charles Dickens', 'Jane Austen'),
  q('arts', 'How many strings does an ordinary guitar have?', 'Six', 'Four', 'Eight'),
  q('arts', 'Which young wizard goes to school at Hogwarts?', 'Harry Potter', 'Gandalf', 'Merlin'),
  q('arts', 'What colour do you get when you mix blue and yellow?', 'Green', 'Purple', 'Orange'),
  q('arts', 'Which band were John, Paul, George and Ringo?', 'The Beatles', 'The Rolling Stones', 'Queen'),
  q('arts', 'Who painted The Starry Night?', 'Vincent van Gogh', 'Claude Monet', 'Pablo Picasso'),
  q('arts', 'What do you call the person who leads an orchestra?', 'The conductor', 'The composer', 'The director'),
  q('arts', 'Which family of instruments does the trumpet belong to?', 'Brass', 'Woodwind', 'Strings'),
  q('arts', 'Who lives in a pineapple under the sea?', 'SpongeBob SquarePants', 'Nemo', 'Ariel'),

  q('sport', 'How many players does one football team have on the field?', 'Eleven', 'Nine', 'Thirteen'),
  q('sport', 'How many rings are on the Olympic flag?', 'Five', 'Four', 'Six'),
  q('sport', 'In which sport do you hit a shuttlecock?', 'Badminton', 'Tennis', 'Squash'),
  q('sport', 'How long is a marathon, to the nearest kilometre?', 'Forty-two', 'Thirty-six', 'Fifty'),
  q('sport', 'Which country won the Rugby World Cup in both twenty nineteen and twenty twenty-three?', 'South Africa', 'New Zealand', 'England'),
  q('sport', 'In tennis, what is a score of zero called?', 'Love', 'Nil', 'Duck'),
  q('sport', 'How many players are in a cricket team?', 'Eleven', 'Nine', 'Fifteen'),
  q('sport', 'In which sport would you do a slam dunk?', 'Basketball', 'Volleyball', 'Netball'),
  q('sport', 'How many holes are there on a full golf course?', 'Eighteen', 'Twelve', 'Twenty'),
  q('sport', 'What colour jersey does the leader of the Tour de France wear?', 'Yellow', 'Green', 'Red'),
  q('sport', 'How many players does a rugby union team have on the field?', 'Fifteen', 'Thirteen', 'Eleven'),
  q('sport', 'In which sport is the Stanley Cup won?', 'Ice hockey', 'Baseball', 'Golf'),

  q('numbers', 'How many minutes are there in a day?', 'One thousand four hundred and forty', 'One thousand two hundred', 'Two thousand'),
  q('numbers', 'How many sides does a hexagon have?', 'Six', 'Five', 'Seven'),
  q('numbers', 'What is the smallest prime number?', 'Two', 'One', 'Three'),
  q('numbers', 'How many zeros are in one million?', 'Six', 'Five', 'Seven'),
  q('numbers', 'What is half of ninety?', 'Forty-five', 'Thirty-five', 'Forty'),
  q('numbers', 'How many days are there in a leap year?', 'Three hundred and sixty-six', 'Three hundred and sixty-five', 'Three hundred and sixty-four'),
  q('numbers', 'How many sides does an octagon have?', 'Eight', 'Six', 'Ten'),
  q('numbers', 'What is twelve times twelve?', 'One hundred and forty-four', 'One hundred and twenty-four', 'One hundred and thirty-two'),
  q('numbers', 'How many degrees are there in a right angle?', 'Ninety', 'Forty-five', 'One hundred and eighty'),
  q('numbers', 'How many seconds are there in an hour?', 'Three thousand six hundred', 'Six hundred', 'Six thousand'),
  q('numbers', 'How many is a dozen?', 'Twelve', 'Ten', 'Twenty'),
  q('numbers', 'How many weeks are there in a year?', 'Fifty-two', 'Forty-eight', 'Fifty-six'),

  q('sa', 'Which city lies at the foot of Table Mountain?', 'Cape Town', 'Durban', 'Pretoria'),
  q('sa', 'What is South Africa\'s national animal?', 'The springbok', 'The lion', 'The kudu'),
  q('sa', 'What is South Africa\'s national flower?', 'The king protea', 'The rose', 'The aloe'),
  q('sa', 'Who became president of South Africa in nineteen ninety-four?', 'Nelson Mandela', 'Thabo Mbeki', 'F W de Klerk'),
  q('sa', 'What is biltong?', 'Dried, cured meat', 'A kind of bread', 'A fizzy drink'),
  q('sa', 'Which is South Africa\'s largest city?', 'Johannesburg', 'Cape Town', 'Bloemfontein'),
  q('sa', 'Which two oceans meet off the South African coast?', 'The Atlantic and the Indian', 'The Pacific and the Indian', 'The Atlantic and the Arctic'),
  q('sa', 'What is South Africa\'s money called?', 'The rand', 'The pula', 'The shilling'),
  q('sa', 'Which is South Africa\'s largest game reserve?', 'The Kruger National Park', 'Addo Elephant Park', 'Pilanesberg'),
  q('sa', 'Which dish is spiced mince baked with an egg topping?', 'Bobotie', 'Bunny chow', 'Potjiekos'),
  q('sa', 'What do South Africans call a barbecue?', 'A braai', 'A potjie', 'A boma'),
  q('sa', 'Which is South Africa\'s highest mountain range?', 'The Drakensberg', 'The Cederberg', 'The Magaliesberg'),
  q('sa', 'How many colours are in the South African flag?', 'Six', 'Four', 'Five'),
]

/** The bank in the old shape (right answer first), for anything that only wants to read it. */
export const quiz: QuizQuestion[] = quizBank.map((b) => ({ ask: b.ask, options: [b.right, ...b.wrong], right: 0, topic: b.topic }))

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

/** The topic somebody named ("on space", "about animals"), if it is one of ours. */
export function topicOf(said: string): QuizTopic | null {
  const t = ` ${plain(said)} `
  for (const topic of quizTopics) {
    if (t.includes(` ${topic.label.toLowerCase()} `)) return topic.key
    // Longest names first inside a topic, so "south africa" is not read as something else.
    for (const word of topic.words.split(' ')) if (word.length > 2 && t.includes(` ${word} `)) return topic.key
  }
  return null
}

/** A bank question with its answers in a random order. */
export function shuffled(b: BankQuestion, random: () => number = Math.random): QuizQuestion {
  const order = [0, 1, 2].map((i) => ({ i, r: random() })).sort((a, b2) => a.r - b2.r).map((x) => x.i)
  const all = [b.right, ...b.wrong]
  return { ask: b.ask, options: order.map((i) => all[i]!) as [string, string, string], right: order.indexOf(0) as 0 | 1 | 2, topic: b.topic }
}

/** `count` different questions, from one topic or from all of them, leaving out ones asked lately. */
export function pickQuestions(topic: QuizTopic | null, count: number, lately: string[] = [], random: () => number = Math.random): QuizQuestion[] {
  const pool = quizBank.filter((b) => !topic || b.topic === topic)
  const fresh = pool.filter((b) => !lately.includes(b.ask))
  const from = (fresh.length >= count ? fresh : pool).map((b) => ({ b, r: random() })).sort((a, b2) => a.r - b2.r)
  return from.slice(0, count).map((x) => shuffled(x.b, random))
}
