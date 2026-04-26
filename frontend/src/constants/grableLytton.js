// 13 risk questions from the published grable-lytton scale
// keep in sync with the python copy in ml-service

export const GRABLE_LYTTON_QUESTIONS = [
  {
    id: 'q1',
    text: 'In general, how would your best friend describe you as a risk taker?',
    options: [
      { letter: 'A', text: 'A real gambler', points: 4 },
      { letter: 'B', text: 'Willing to take risks after completing adequate research', points: 3 },
      { letter: 'C', text: 'Cautious', points: 2 },
      { letter: 'D', text: 'A real risk avoider', points: 1 },
    ],
  },
  {
    id: 'q2',
    text: 'You are on a TV game show and can choose one of the following; which would you take?',
    options: [
      { letter: 'A', text: '$1,000 in cash', points: 1 },
      { letter: 'B', text: 'A 50% chance at winning $5,000', points: 2 },
      { letter: 'C', text: 'A 25% chance at winning $10,000', points: 3 },
      { letter: 'D', text: 'A 5% chance at winning $100,000', points: 4 },
    ],
  },
  {
    id: 'q3',
    text: 'You have just finished saving for a "once-in-a-lifetime" vacation. Three weeks before you plan to leave, you lose your job. You would:',
    options: [
      { letter: 'A', text: 'Cancel the vacation', points: 1 },
      { letter: 'B', text: 'Take a much more modest vacation', points: 2 },
      { letter: 'C', text: 'Go as scheduled, reasoning that you need the time to prepare for a job search', points: 3 },
      { letter: 'D', text: 'Extend your vacation, because this might be your last chance to go first-class', points: 4 },
    ],
  },
  {
    id: 'q4',
    text: 'If you unexpectedly received $20,000 to invest, what would you do?',
    options: [
      { letter: 'A', text: 'Deposit it in a bank account, money market account, or insured CD', points: 1 },
      { letter: 'B', text: 'Invest it in safe high-quality bonds or bond mutual funds', points: 2 },
      { letter: 'C', text: 'Invest it in stocks or stock mutual funds', points: 3 },
    ],
  },
  {
    id: 'q5',
    text: 'In terms of experience, how comfortable are you investing in stocks or stock mutual funds?',
    options: [
      { letter: 'A', text: 'Not at all comfortable', points: 1 },
      { letter: 'B', text: 'Somewhat comfortable', points: 2 },
      { letter: 'C', text: 'Very comfortable', points: 3 },
    ],
  },
  {
    id: 'q6',
    text: 'When you think of the word "risk," which of the following words comes to mind first?',
    options: [
      { letter: 'A', text: 'Loss', points: 1 },
      { letter: 'B', text: 'Uncertainty', points: 2 },
      { letter: 'C', text: 'Opportunity', points: 3 },
      { letter: 'D', text: 'Thrill', points: 4 },
    ],
  },
  {
    id: 'q7',
    text: 'Some experts are predicting prices of assets such as gold, jewels, collectibles, and real estate (hard assets) to increase in value; bond prices may fall, however experts tend to agree that government bonds are relatively safe. Most of your investment assets are now in high-interest government bonds. What would you do?',
    options: [
      { letter: 'A', text: 'Hold the bonds', points: 1 },
      { letter: 'B', text: 'Sell the bonds, put half the proceeds into money market accounts, and the other half into hard assets', points: 2 },
      { letter: 'C', text: 'Sell the bonds and put the total proceeds into hard assets', points: 3 },
      { letter: 'D', text: 'Sell the bonds, put all the money into hard assets, and borrow additional money to buy more', points: 4 },
    ],
  },
  {
    id: 'q8',
    text: 'Given the best and worst case returns of the four investment choices below, which would you prefer?',
    options: [
      { letter: 'A', text: '$200 gain best case; $0 gain/loss worst case', points: 1 },
      { letter: 'B', text: '$800 gain best case; $200 loss worst case', points: 2 },
      { letter: 'C', text: '$2,600 gain best case; $800 loss worst case', points: 3 },
      { letter: 'D', text: '$4,800 gain best case; $2,400 loss worst case', points: 4 },
    ],
  },
  {
    id: 'q9',
    text: 'In addition to whatever you own, you have been given $1,000. You are now asked to choose between:',
    options: [
      { letter: 'A', text: 'A sure gain of $500', points: 1 },
      { letter: 'B', text: 'A 50% chance to gain $1,000 and a 50% chance to gain nothing', points: 3 },
    ],
  },
  {
    id: 'q10',
    text: 'In addition to whatever you own, you have been given $2,000. You are now asked to choose between:',
    options: [
      { letter: 'A', text: 'A sure loss of $500', points: 1 },
      { letter: 'B', text: 'A 50% chance to lose $1,000 and a 50% chance to lose nothing', points: 3 },
    ],
  },
  {
    id: 'q11',
    text: 'Suppose a relative left you an inheritance of $100,000, stipulating in the will that you invest ALL the money in ONE of the following choices. Which one would you select?',
    options: [
      { letter: 'A', text: 'A savings account or money market mutual fund', points: 1 },
      { letter: 'B', text: 'A mutual fund that owns stocks and bonds', points: 2 },
      { letter: 'C', text: 'A portfolio of 15 common stocks', points: 3 },
      { letter: 'D', text: 'Commodities like gold, silver, and oil', points: 4 },
    ],
  },
  {
    id: 'q12',
    text: 'If you had to invest $20,000, which of the following investment choices would you find most appealing?',
    options: [
      { letter: 'A', text: '60% in low-risk, 30% in medium-risk, 10% in high-risk investments', points: 1 },
      { letter: 'B', text: '30% in low-risk, 40% in medium-risk, 30% in high-risk investments', points: 2 },
      { letter: 'C', text: '10% in low-risk, 40% in medium-risk, 50% in high-risk investments', points: 3 },
    ],
  },
  {
    id: 'q13',
    text: "Your trusted friend and neighbour, an experienced geologist, is putting together a group of investors to fund an exploratory gold mining venture. The venture could pay back 50 to 100 times the investment if successful. If the mine is a bust, the entire investment is worthless. Your friend estimates the chance of success is only 20%. If you had the money, how much would you invest?",
    options: [
      { letter: 'A', text: 'Nothing', points: 1 },
      { letter: 'B', text: "One month's salary", points: 2 },
      { letter: 'C', text: "Three months' salary", points: 3 },
      { letter: 'D', text: "Six months' salary", points: 4 },
    ],
  },
];

export const GRABLE_LYTTON_SOURCE =
  'Grable & Lytton (1999), Financial Services Review 8, 163-181';
