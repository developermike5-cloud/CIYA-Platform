/* Landing page copy ported from design/landing/ciya-landing.html (the prototype
   is the source of truth for look and behaviour). Student result cards are the
   prototype's marked placeholders: replace with real students, with their
   permission, before launch. */

export type TrackId = 'landing' | 'ecommerce' | 'portfolio';

export const TRACK_LABELS: Record<TrackId, string> = {
  landing: 'Landing Page Creation',
  ecommerce: 'E-commerce Website Creation',
  portfolio: 'Portfolio Website Creation',
};

export const TRACK_SHORT: Record<TrackId, string> = {
  landing: 'Landing page',
  ecommerce: 'Online store',
  portfolio: 'Portfolio',
};

/** Filter chip labels for the student results section. */
export const RESULT_FILTERS: { id: 'all' | TrackId; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'landing', label: 'Landing pages' },
  { id: 'ecommerce', label: 'Online stores' },
  { id: 'portfolio', label: 'Portfolios' },
];

/** A sample project shown on the landing page. The back of its flip card
    embeds the live preview; nothing inside the preview links off the page. */
export interface StudentWin {
  track: TrackId;
  title: string;
  blurb: string;
  /** Card-front cover image, about 4:3. */
  photo: string;
  /** Where the live preview loads: a local file under /previews or an external URL. */
  preview: string;
  /** External previews keep their own origin inside the locked frame. */
  external?: boolean;
  /** Back-of-card copy: what the project does and things to try inside it. */
  what: string;
  inside: string[];
  chips: string[];
}

export const STUDENT_WINS: StudentWin[] = [
  {
    track: 'landing',
    title: 'The Sabi Alaga',
    blurb: 'Booking site for a Yoruba traditional wedding host. Lagos and Ibadan.',
    photo: '/previews/cover-sabi-alaga.jpg',
    preview: 'https://www.sabialaga.name.ng/',
    external: true,
    what: 'Sabi hosts introductions, engagements and traditional weddings with dobale, joy and order. The site introduces the work, shows real wedding clips and collects booking requests through a form that opens WhatsApp with everything ready to send.',
    inside: [
      'Fill the booking form at the bottom: it opens WhatsApp with your message ready',
      'Watch the real wedding clips in the Work section',
      'Read what past clients say about their day',
    ],
    chips: ['Live client site', 'Booking form', 'Video gallery'],
  },
  {
    track: 'landing',
    title: 'Oja',
    blurb: 'Bookkeeping web app for market traders: invoices, stock and debtors.',
    photo: '/previews/cover-oja.jpg',
    preview: '/previews/oja.html',
    what: 'Oja replaces the exercise book for Nigerian shops: send invoices on WhatsApp, track stock by the carton, chase debtors politely and see profit at the end of every day. The page carries a working demo with sample data from a provision store in Aba.',
    inside: [
      'Switch between the Invoices, Stock, Who owes me and Reports tabs',
      'Change a quantity or tap Reorder on the stock table',
      'Compare the pricing plans and try the sign-up form',
    ],
    chips: ['Working demo', 'Sample data', 'Charts and tables'],
  },
  {
    track: 'ecommerce',
    title: 'Adire & Co.',
    blurb: 'Online store for an adire fashion house, with WhatsApp checkout.',
    photo: '/previews/cover-adire.jpg',
    preview: '/previews/adire-co.html',
    what: 'Kaftans, shirts, wrap dresses and yardage from an Abeokuta dye house, sewn in Lagos. The store carries a full catalogue with colourway pickers, a cart, delivery prices for all 36 states and checkout over WhatsApp.',
    inside: [
      'Tap a colourway and watch the cloth change pattern and colour',
      'Filter the collection by category or search it, then add to cart',
      'Check delivery to any state and open the size guide',
    ],
    chips: ['Full store', 'Cart and filters', 'WhatsApp checkout'],
  },
  {
    track: 'landing',
    title: 'SunGrid Power',
    blurb: 'Solar installer site with a live five-year savings calculator.',
    photo: '/previews/cover-sungrid.jpg',
    preview: '/previews/sungrid-power.html',
    what: 'Solar and inverter systems for Nigerian homes, shops and clinics, installed in 3 to 5 days with payment plans. The page sizes a real system from your generator spend and plots fuel against solar over five years.',
    inside: [
      'Drag the fuel-spend dial and watch the kWh meter recalculate',
      'Tap a load row to put it on the meter',
      'Compare the four packages, then try the free site-visit form',
    ],
    chips: ['Live calculator', 'Quote builder', 'Payment plans'],
  },
];

export const VALUES_CARDS: { icon: 'bulb' | 'gift' | 'compass' | 'wallet'; title: string; text: string }[] = [
  { icon: 'bulb', title: 'Learn by Doing', text: 'Practical, hands-on training that gets you results within 5 days.' },
  { icon: 'gift', title: 'Free to Begin', text: 'Beginner courses are completely free. No barriers to entry.' },
  { icon: 'compass', title: 'Next-Gen Tech', text: 'Forget difficult coding. Let smart tools do the heavy lifting while you create.' },
  { icon: 'wallet', title: 'Earn or Save', text: 'Use your skills to save money or charge clients for services.' },
];

export const HOW_STEPS: { title: string; text: string; mediaSpec: string; media?: string }[] = [
  {
    title: 'Pick Your Creator Track',
    text: 'Choose between Landing Pages, E-commerce Stores, and Portfolio Websites. Start with the free beginner course, no commitment needed.',
    mediaSpec: 'Image · 4:5 portrait · at least 800x1000 · Student choosing a course track on a phone',
  },
  {
    title: 'Join the 5-Day Training',
    text: "Attend daily live or recorded sessions with practical exercises. Each day builds on the last. By day 5 you'll have a real website live to show.",
    mediaSpec: 'Image · 4:5 portrait · at least 800x1000 · Live class or screen-share training session',
  },
  {
    title: 'Apply or Advance',
    text: 'Use the beginner skills to save money or start up. When ready, upgrade to Advanced or Masterclass to unlock professional-grade client potential.',
    mediaSpec: 'Image · 4:5 portrait · at least 800x1000 · Student proudly showing a finished website',
  },
];

export const WHY_CARDS: { icon: 'gift' | 'zap' | 'case'; title: string; text: string }[] = [
  { icon: 'gift', title: 'Free Entry, Zero Barriers', text: "The beginner course is completely free. You shouldn't have to pay to start learning skills that can change your life." },
  { icon: 'zap', title: '5 Days. Real Results.', text: "We don't waste your time. In 5 focused days, you'll complete a real project and have a skill you can use immediately." },
  { icon: 'case', title: 'Create Your Own Job', text: "Don't wait for employment. Build a freelance career or business around skills that companies and clients genuinely pay for." },
];

export const FAQS: { q: string; a: string }[] = [
  {
    q: 'Do I need to know how to code?',
    a: 'No. You learn to direct AI tools with clear instructions. Smart tools handle the technical work while you focus on creating and delivering results.',
  },
  {
    q: 'What does it cost?',
    a: 'Beginner courses are 100% free. Advanced is ₦15,000 and Masterclass is ₦30,000, each as a 5-day course.',
  },
  {
    q: 'Which tracks can I join?',
    a: 'Landing Page Creation, E-commerce Website Creation and Portfolio Website Creation. Each one has Beginner, Advanced and Masterclass levels.',
  },
  {
    q: 'How do I earn from what I learn?',
    a: 'Beginner skills help you launch your own site and save money. Advanced and Masterclass teach you to find, price and deliver client projects, so you can offer websites as a service.',
  },
  {
    q: 'When does the next cohort start?',
    a: 'Cohort 4 is coming. Join the WhatsApp community to get launch updates as soon as dates are announced.',
  },
];

export const WHATSAPP_URL = 'https://chat.whatsapp.com/BzyYP0DyV2TFRqzfrrCXYi?s=cl&p=a&mlu=3';

export const naira = (n: number) => '₦' + Math.round(n).toLocaleString('en-NG');

/** Course demo clip per track, reused from the live site's existing media. */
export const COURSE_DEMO_VIDEO: Record<TrackId, string | undefined> = {
  landing: 'https://res.cloudinary.com/qgvszym1/video/upload/a79c48c3e64b87dd05785e11a7bbfd24_xtpnvp.mp4',
  ecommerce: 'https://res.cloudinary.com/qgvszym1/video/upload/5b233e180530fcf94134bfed78e2c49d_720w_gqclim.mp4',
  portfolio: 'https://res.cloudinary.com/qgvszym1/video/upload/704f7970e09360476c34e5b8dd6a1239_720w_hkdauz.mp4',
};

/** Faded website sample shown behind the Courses section per track. No real screenshots yet. */
export const COURSE_BG_SRC: Record<TrackId, string | undefined> = {
  landing: undefined,
  ecommerce: undefined,
  portfolio: undefined,
};
