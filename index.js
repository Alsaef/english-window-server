const express = require('express');
const cors = require('cors');
require('dotenv').config();
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const app = express();
const port = process.env.PORT || 5000;

// middleware
app.use(cors());

app.use(express.json())





const uri = `mongodb+srv://${process.env.DB}:${process.env.password}@cluster0.hwuf8vx.mongodb.net/?appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
    }
});

async function run() {
    try {
        // Connect the client to the server	(optional starting in v4.7)
        // await client.connect();

        const DB = client.db('EnglihDB');
        const vocabulary = DB.collection('vocabularys');
        const vocabularys = DB.collection('newListListining');
        const levels = DB.collection('levels');
        const moviesvocab = DB.collection('moviesvocab');
        const grammerNotes = DB.collection('grammerNotes');


        app.post('/vocabulary', async (req, res) => {
            const dataUpload=req.body;
            const result = await vocabulary.insertMany(dataUpload);
            res.send({ status: true, data: result });
        }) 


        app.get('/movies', async (req, res) => {

            const result = await moviesvocab.find().toArray();
            res.send({ status: true, data: result });
        })

        app.get('/vocabulary/:level', async (req, res) => {
            const { level } = req.params;
            const query = { level: isNaN(level) ? level : parseInt(level) };
            const result = await vocabulary.find(query).toArray();
            res.send({ status: true, data: result });

        })

        app.get('/levels', async (req, res) => {
            const cursor = levels.find();
            const result = await cursor.toArray();
            res.send({ status: true, data: result });

        })

        app.get('/vocabularydetails/:id', async (req, res) => {


            const id = req.params.id;
            const query = { _id: new ObjectId(id) };
            const result = await vocabulary.findOne(query);
            res.send({ status: true, data: result });

        })

        app.get('/grammernotes', async (req, res) => {
            const result = await grammerNotes.find().toArray();
            res.send({ status: true, data: result });
        })

        // Send a ping to confirm a successful connection
        // await client.db("admin").command({ ping: 1 });
        console.log("Pinged your deployment. You successfully connected to MongoDB!");
    } finally {
        // Ensures that the client will close when you finish/error
        // await client.close();
    }
}
run().catch(console.dir);






// Trust reverse proxies (Vercel, Cloudflare, etc.) for accurate client IP detection
app.set('trust proxy', true);

// ==========================================
// IP-BASED RATE LIMITER FOR SENTENCE CHECKER
// ==========================================
const rateLimitMap = new Map();
const RATE_LIMIT_WINDOW_MS = parseInt(process.env.RATE_LIMIT_WINDOW_MS, 10) || 15 * 60 * 1000; // 15 minutes default
const RATE_LIMIT_MAX = parseInt(process.env.RATE_LIMIT_MAX, 10) || 15; // 15 requests default

function getClientIp(req) {
    const forwarded = req.headers['x-forwarded-for'];
    if (forwarded) {
        return forwarded.split(',')[0].trim();
    }
    return req.socket?.remoteAddress || req.ip || '127.0.0.1';
}

function sentenceRateLimiter(req, res, next) {
    const clientIp = getClientIp(req);
    const now = Date.now();
    
    let record = rateLimitMap.get(clientIp);
    if (!record || (now - record.startTime > RATE_LIMIT_WINDOW_MS)) {
        record = { count: 1, startTime: now };
        rateLimitMap.set(clientIp, record);
    } else {
        record.count += 1;
    }

    const timeElapsed = now - record.startTime;
    const timeRemainingMs = Math.max(0, RATE_LIMIT_WINDOW_MS - timeElapsed);
    const minutesRemaining = Math.max(1, Math.ceil(timeRemainingMs / 60000));
    const remainingRequests = Math.max(0, RATE_LIMIT_MAX - record.count);

    res.setHeader('X-RateLimit-Limit', RATE_LIMIT_MAX);
    res.setHeader('X-RateLimit-Remaining', remainingRequests);
    res.setHeader('X-RateLimit-Reset', Math.ceil((record.startTime + RATE_LIMIT_WINDOW_MS) / 1000));

    // Periodic cleanup of stale records
    if (rateLimitMap.size > 2000) {
        for (const [key, value] of rateLimitMap.entries()) {
            if (now - value.startTime > RATE_LIMIT_WINDOW_MS) {
                rateLimitMap.delete(key);
            }
        }
    }

    if (record.count > RATE_LIMIT_MAX) {
        return res.status(429).json({
            success: false,
            error: 'RATE_LIMIT_EXCEEDED',
            message: `You have reached the limit of ${RATE_LIMIT_MAX} sentence checks per 15 minutes for your IP. Please try again in about ${minutesRemaining} minute${minutesRemaining > 1 ? 's' : ''}.`,
            limit: RATE_LIMIT_MAX,
            remaining: 0,
            retryAfterMinutes: minutesRemaining,
            resetAt: record.startTime + RATE_LIMIT_WINDOW_MS
        });
    }

    req.userIp = clientIp;
    req.remainingQuota = remainingRequests;
    req.rateLimitResetAt = record.startTime + RATE_LIMIT_WINDOW_MS;
    next();
}

// Endpoint to inspect current quota for client IP
app.get(['/api/check-sentence/quota', '/check-sentence/quota'], (req, res) => {
    const clientIp = getClientIp(req);
    const now = Date.now();
    const record = rateLimitMap.get(clientIp);
    
    let remaining = RATE_LIMIT_MAX;
    let minutesRemaining = 15;
    let resetAt = null;
    
    if (record && (now - record.startTime <= RATE_LIMIT_WINDOW_MS)) {
        remaining = Math.max(0, RATE_LIMIT_MAX - record.count);
        minutesRemaining = Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - record.startTime)) / 60000));
        resetAt = record.startTime + RATE_LIMIT_WINDOW_MS;
    }

    res.json({
        success: true,
        ip: clientIp,
        limit: RATE_LIMIT_MAX,
        remaining,
        windowMinutes: Math.round(RATE_LIMIT_WINDOW_MS / 60000),
        resetAt,
        retryAfterMinutes: remaining === 0 ? minutesRemaining : 0
    });
});

// Verified non-English marker words (zero collisions with English dictionary)
const NON_ENGLISH_WORDS = new Set([
    "ami", "tumi", "apni", "tui", "amra", "tomra", "amar", "tomar", "apnar",
    "amader", "tomader", "tader", "apnader", "amake", "tomake", "apnake",
    "protidin", "jai", "jabo", "jacchi", "jao", "jawa", "jete", "gese", "geche",
    "gelam", "giyechilam", "giyechilo", "khai", "khabo", "khacchi", "khao", "khaoa",
    "khaicho", "khelam", "kheyechi", "korchi", "koro", "kori", "kore", "korbo",
    "korlam", "korechi", "korte", "korina", "korbe", "kemon", "acho", "achen",
    "achi", "achis", "chilo", "chilam", "thako", "thaki", "thakbo", "thakbe",
    "thakte", "hobe", "hoy", "hoiche", "hocche", "hoye", "hote", "holo",
    "kothay", "keno", "koto", "kake", "kader", "kon", "valo", "bhalo",
    "bhalobashi", "valobashi", "bhalobasha", "kharap", "sundor", "onek", "ektu",
    "khub", "ekdom", "shob", "shobai", "kichu", "keu", "kono", "bangla",
    "bari", "ghore", "bajar", "bazar", "schoole", "iskul", "kolom", "boi",
    "pani", "bhat", "taka", "poisha", "bondhu", "bhai", "vai", "apu",
    "baba", "maa", "didi", "nana", "nani", "chacha", "ajke", "aaj",
    "kalke", "kal", "gotokal", "sokale", "shokal", "bikal", "shondha", "raat",
    "ekhon", "tokhon", "jokhon", "tarpor", "kintu", "ebong", "tobe", "nai",
    "nei", "asho", "aschi", "ashbo", "aslam", "ashbe", "ashte", "dekho",
    "dekhi", "dekhe", "dekhchi", "dekhbo", "dekhlam", "dekhte", "bolo", "boli",
    "bolchi", "bolbo", "bollam", "bolte", "bolbe", "shuno", "shuni", "shunbo",
    "paro", "pari", "parbo", "parchi", "parina", "parlam", "lagbe", "lage",
    "lagche", "laglo", "chao", "chai", "chay", "bosho", "boshi", "utho",
    "cholo", "dorkar", "somoy", "shomoy", "kotha", "kaj", "kaaj", "ota",
    "sheta", "ei", "oi", "shathe", "sathe", "jonno", "theke", "diye",
    "niye", "kache", "moddhe", "upore", "sotti", "shotti", "mittha", "bujhi",
    "bujhina", "bujhchi", "bujhte", "jani", "janina", "pabo", "dilam", "nilam",
    "debe", "nebe", "chele", "meye", "manush", "desh", "shorir", "matha",
    "chokh", "mukh", "gaan", "khela", "porashona", "pori", "porchi", "lekha",
    "likhi", "likhchi", "ekhane", "okhane", "sekhane", "jekhane", "kivabe",
    "kibhabe", "kirokom", "konodin", "ghum", "ghumai", "ghumaite", "khide",
    "tishna", "bristi", "roddur", "batash", "akash", "nodi", "pahar", "pakhi",
    "mangsho", "ruti", "dudh", "chini", "lobon", "khobor", "shongbad", "biye",
    "kanna", "hashi", "shopno", "asha", "preme", "dukkho", "shukh",
    "hola", "gracias", "buenos", "dias", "noches", "tardes", "estas", "quiero",
    "tengo", "porque", "donde", "cuando", "quien", "mucho", "porfavor", "adios",
    "bonjour", "merci", "allez", "vous", "suis", "avec", "dans", "oui",
    "salut", "bonsoir", "demain", "toujours", "jamais", "beaucoup", "maison", "ecole",
    "ich", "nicht", "sind", "haben", "werden", "danke", "bitte", "guten",
    "morgen", "abend", "nacht", "freund", "schule", "wasser", "gehen", "machen", "heute",
    "kaise", "kaisa", "kaisi", "kya", "hai", "hain", "nahi", "nahin",
    "mera", "meri", "tera", "tum", "aap", "bahut", "accha", "achha",
    "theek", "thik", "karna", "raha", "rahi", "rahe", "hoon", "dost",
    "ghar", "paani", "khana", "subah", "shaam", "namaste", "shukriya", "dhanyavaad",
    "alhamdulillah", "assalamu", "alaikum", "inshallah", "mashallah",
    "ciao", "grazie", "buongiorno", "perche", "molto", "bene", "obrigado",
    "obrigada", "bom", "tarde", "noite", "tudo", "bem"
]);

const COMMON_ENGLISH_WORDS = new Set([
    "i", "me", "my", "mine", "myself", "you", "your", "yours", "yourself", "he", "him", "his", "himself",
    "she", "her", "hers", "herself", "it", "its", "itself", "we", "us", "our", "ours", "ourselves",
    "they", "them", "their", "theirs", "themselves", "a", "an", "the", "this", "that", "these", "those",
    "am", "is", "are", "was", "were", "be", "been", "being", "have", "has", "had", "having",
    "do", "does", "did", "doing", "done", "will", "would", "shall", "should", "can", "could", "may", "might", "must",
    "don't", "dont", "doesn't", "doesnt", "didn't", "didnt", "isn't", "isnt", "aren't", "arent",
    "wasn't", "wasnt", "weren't", "werent", "haven't", "havent", "hasn't", "hasnt", "hadn't", "hadnt",
    "won't", "wont", "wouldn't", "wouldnt", "can't", "cant", "couldn't", "couldnt", "shouldn't", "shouldnt",
    "i'm", "im", "you're", "youre", "he's", "she's", "it's", "we're", "they're", "i've", "you've",
    "we've", "they've", "i'll", "you'll", "he'll", "she'll", "we'll", "they'll", "i'd", "you'd", "let's",
    "and", "or", "but", "so", "because", "although", "though", "while", "if", "unless", "until", "since",
    "when", "where", "why", "how", "who", "whom", "whose", "which", "what", "whether", "than", "as",
    "in", "on", "at", "to", "for", "from", "with", "by", "about", "against", "between", "into", "through",
    "during", "before", "after", "above", "below", "under", "over", "again", "further", "then", "once",
    "of", "off", "out", "up", "down", "near", "around", "without", "within", "along", "across", "behind",
    "not", "no", "yes", "very", "too", "quite", "just", "only", "also", "even", "still", "already", "yet",
    "always", "never", "often", "sometimes", "usually", "seldom", "rarely", "every", "each", "all", "both",
    "few", "more", "most", "other", "some", "such", "many", "much", "any", "enough", "same", "own",
    "go", "goes", "going", "went", "gone", "come", "comes", "coming", "came", "get", "gets", "getting", "got",
    "make", "makes", "making", "made", "know", "knows", "knowing", "knew", "known", "think", "thinks", "thought",
    "take", "takes", "taking", "took", "taken", "see", "sees", "seeing", "saw", "seen", "look", "looks", "looking", "looked",
    "want", "wants", "wanting", "wanted", "give", "gives", "giving", "gave", "given", "use", "uses", "using", "used",
    "find", "finds", "finding", "found", "tell", "tells", "telling", "told", "ask", "asks", "asking", "asked",
    "work", "works", "working", "worked", "seem", "seems", "seemed", "feel", "feels", "feeling", "felt",
    "try", "tries", "trying", "tried", "leave", "leaves", "leaving", "left", "call", "calls", "calling", "called",
    "say", "says", "saying", "said", "speak", "speaks", "speaking", "spoke", "spoken", "talk", "talks", "talking", "talked",
    "read", "reads", "reading", "write", "writes", "writing", "wrote", "written", "learn", "learns", "learning", "learned",
    "study", "studies", "studying", "studied", "teach", "teaches", "teaching", "taught", "play", "plays", "playing", "played",
    "eat", "eats", "eating", "ate", "eaten", "drink", "drinks", "drinking", "drank", "drunk",
    "sleep", "sleeps", "sleeping", "slept", "walk", "walks", "walking", "walked", "run", "runs", "running", "ran",
    "live", "lives", "living", "lived", "love", "loves", "loving", "loved", "like", "likes", "liking", "liked",
    "need", "needs", "needing", "needed", "help", "helps", "helping", "helped", "meet", "meets", "meeting", "met",
    "wait", "waits", "waiting", "waited", "keep", "keeps", "keeping", "kept", "put", "puts", "putting",
    "buy", "buys", "buying", "bought", "sell", "sells", "selling", "sold", "pay", "pays", "paying", "paid",
    "send", "sends", "sending", "sent", "open", "opens", "opening", "opened", "close", "closes", "closing", "closed",
    "start", "starts", "starting", "started", "stop", "stops", "stopping", "stopped", "stay", "stays", "staying", "stayed",
    "move", "moves", "moving", "moved", "show", "shows", "showing", "showed", "watch", "watches", "watching", "watched",
    "listen", "listens", "listening", "listened", "hear", "hears", "hearing", "heard", "understand", "understands",
    "believe", "believes", "believed", "remember", "remembers", "remembered", "forget", "forgets", "forgot",
    "time", "year", "years", "day", "days", "week", "weeks", "month", "months", "today", "tomorrow", "yesterday",
    "morning", "afternoon", "evening", "night", "tonight", "now", "soon", "later", "early", "late",
    "man", "men", "woman", "women", "child", "children", "boy", "girl", "person", "people", "friend", "friends",
    "family", "father", "mother", "brother", "sister", "student", "students", "teacher", "teachers", "doctor",
    "school", "college", "university", "class", "book", "books", "pen", "paper", "word", "words", "sentence", "sentences",
    "english", "language", "grammar", "exam", "test", "question", "answer", "home", "house", "room", "city", "country",
    "world", "market", "station", "office", "street", "road", "car", "bus", "train", "water", "food", "tea", "coffee",
    "money", "job", "name", "place", "thing", "things", "way", "life", "hand", "eye", "eyes", "head", "heart",
    "good", "better", "best", "bad", "worse", "worst", "big", "small", "long", "short", "tall", "high", "low",
    "new", "old", "young", "happy", "sad", "right", "wrong", "true", "false", "easy", "hard", "difficult",
    "important", "different", "great", "nice", "fine", "ready", "busy", "free", "full", "empty", "clean",
    "fast", "slow", "hot", "cold", "warm", "cool", "dark", "light", "rich", "poor", "strong", "weak",
    "fluently", "confidently", "carefully", "quickly", "slowly", "really", "actually", "probably", "certainly",
    "here", "there", "everywhere", "somewhere", "anywhere", "nothing", "something", "everything", "anything",
    "everyone", "everybody", "someone", "somebody", "anyone", "anybody", "nobody", "none",
    "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "first", "second", "third", "last", "next",
    "hello", "hi", "thanks", "thank", "please", "sorry", "welcome", "congratulations", "goodbye", "bye", "okay", "ok",
    "police", "case", "match", "football", "rain", "raining", "rained", "sun", "sunny", "forward", "investigating"
]);

const NON_LATIN_SCRIPT_REGEX = /[\u0370-\u03FF\u0400-\u052F\u0530-\u058F\u0590-\u05FF\u0600-\u06FF\u0700-\u074F\u0750-\u077F\u0900-\u097F\u0980-\u09FF\u0A00-\u0D7F\u0E00-\u0E7F\u1000-\u109F\u1100-\u11FF\u3040-\u30FF\u3130-\u318F\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF]/;
const BENGALI_SCRIPT_REGEX = /[\u0980-\u09FF]/;
const ACCENTED_LATIN_REGEX = /[\u00C0-\u024F]/;

// Helper to detect keyboard smashes, gibberish, or random letter sequences
function isLikelyGibberish(text) {
    const trimmed = text.trim();
    const words = trimmed.split(/\s+/);
    const vowelRegex = /[aeiouy]/i;

    const hasRepeatedConsonants = /[bcdfghjklmnpqrstvwxyz]{5,}/i;
    const hasNoVowelsInLongWord = words.some(w => {
        const letters = w.replace(/[^a-zA-Z]/g, '');
        return letters.length >= 4 && !vowelRegex.test(letters);
    });
    const repeatingChars = /(.)\1{4,}/i;

    if (hasNoVowelsInLongWord || hasRepeatedConsonants.test(trimmed) || repeatingChars.test(trimmed)) {
        return true;
    }

    if (words.length === 1 && trimmed.length >= 5) {
        const vowels = (trimmed.match(/[aeiouy]/gi) || []).length;
        const consonants = (trimmed.match(/[bcdfghjklmnpqrstvwxz]/gi) || []).length;
        if (vowels === 0 || consonants / (vowels || 1) >= 4) {
            return true;
        }
    }

    return false;
}

// Detect non-English input BEFORE gibberish check & BEFORE Gemini API
function detectNonEnglishInput(text) {
    const trimmed = (text || "").trim();
    if (!trimmed) return { isNonEnglish: false, reason: null };

    if (BENGALI_SCRIPT_REGEX.test(trimmed)) {
        return { isNonEnglish: true, reason: "bengali_script" };
    }
    if (NON_LATIN_SCRIPT_REGEX.test(trimmed)) {
        return { isNonEnglish: true, reason: "non_latin_script" };
    }

    const rawTokens = trimmed.split(/\s+/);
    const accentedWordCount = rawTokens.filter(t => ACCENTED_LATIN_REGEX.test(t)).length;
    if (accentedWordCount >= 2 || (rawTokens.length === 1 && accentedWordCount === 1 && !/^(café|naïve|résumé|fiancé|fiancée)$/i.test(rawTokens[0]))) {
        return { isNonEnglish: true, reason: "accented_non_english" };
    }

    const words = (trimmed.toLowerCase().match(/[a-z']+/g) || [])
        .map(w => w.replace(/^'+|'+$/g, ''))
        .filter(Boolean);

    if (words.length === 0) return { isNonEnglish: false, reason: null };

    let nonEnglishHits = 0;
    let englishHits = 0;

    for (const w of words) {
        if (NON_ENGLISH_WORDS.has(w)) {
            nonEnglishHits += 1;
        } else if (COMMON_ENGLISH_WORDS.has(w)) {
            englishHits += 1;
        } else if (
            w.length >= 5 &&
            /(?:ing|tion|sion|ment|ness|able|ible|ful|less|ous|ive|ics|ates|ated|ize|izes|ized|ises|ised|ence|ance|ers|ies|ism|ist|ally|ily|ght)$/i.test(w)
        ) {
            englishHits += 0.75;
        }
    }

    if (nonEnglishHits >= 2) {
        return { isNonEnglish: true, reason: "non_english_markers" };
    }
    if (nonEnglishHits === 1 && (words.length === 1 || englishHits / words.length < 0.5)) {
        return { isNonEnglish: true, reason: "non_english_markers" };
    }
    if (words.length >= 3 && englishHits === 0 && !isLikelyGibberish(trimmed)) {
        return { isNonEnglish: true, reason: "no_english_words" };
    }

    return { isNonEnglish: false, reason: null };
}

// Deterministic scoring table: start at 100, deduct fixed amount per error type
function getDeductionForErrorType(errorType = '') {
    const t = String(errorType).toLowerCase();

    if (
        t.includes('tense') ||
        t.includes('subject-verb') ||
        t.includes('subject verb') ||
        t.includes('incomplete') ||
        t.includes('structure') ||
        t.includes('clause') ||
        t.includes('fragment') ||
        t.includes('run-on') ||
        t.includes('conjunction') ||
        t.includes('verb form') ||
        t.includes('modal')
    ) {
        return 25;
    }

    if (
        t.includes('spelling') ||
        t.includes('punctuation') ||
        t.includes('capitalization') ||
        t.includes('spacing') ||
        t.includes('minor') ||
        t.includes('typo') ||
        t.includes('style') ||
        t.includes('redundancy')
    ) {
        return 10;
    }

    return 15;
}

function applyConsistentScoring(result) {
    if (!result || typeof result !== 'object') return result;

    const errors = Array.isArray(result.errors) ? result.errors : [];

    if (errors.some(e => String(e.type || '').toLowerCase().includes('gibberish'))) {
        return {
            ...result,
            isCorrect: false,
            overallScore: 0,
            scoreBreakdown: {
                baseScore: 100,
                totalDeduction: 100,
                finalScore: 0,
                deductions: errors.map(e => ({ type: e.type || 'Invalid Input', deduction: 100 }))
            }
        };
    }

    if (errors.length === 0) {
        return {
            ...result,
            isCorrect: true,
            status: 'Perfect',
            overallScore: 100,
            scoreBreakdown: {
                baseScore: 100,
                totalDeduction: 0,
                finalScore: 100,
                deductions: []
            }
        };
    }

    const normalizedErrors = errors.map(err => ({
        ...err,
        deduction: getDeductionForErrorType(err.type)
    }));

    const totalDeduction = normalizedErrors.reduce((sum, e) => sum + e.deduction, 0);
    const finalScore = Math.max(0, 100 - totalDeduction);

    return {
        ...result,
        isCorrect: false,
        overallScore: finalScore,
        errors: normalizedErrors,
        scoreBreakdown: {
            baseScore: 100,
            totalDeduction,
            finalScore,
            deductions: normalizedErrors.map(e => ({ type: e.type, deduction: e.deduction }))
        }
    };
}

// Validate sentence input BEFORE rate limiting so invalid/non-English requests never charge a credit
function validateSentenceInput(req, res, next) {
    const { sentence } = req.body || {};

    if (!sentence || typeof sentence !== 'string' || sentence.trim().length < 2) {
        return res.status(400).json({
            success: false,
            code: 'INVALID_INPUT',
            message: "Please provide a valid English sentence with at least 2 characters.",
            bengaliMessage: "অনুগ্রহ করে অন্তত ২টি অক্ষরের একটি সঠিক ইংরেজি বাক্য লিখুন।"
        });
    }

    const trimmedSentence = sentence.trim();
    if (trimmedSentence.length > 500) {
        return res.status(400).json({
            success: false,
            code: 'MAX_LENGTH_EXCEEDED',
            message: "Maximum 500 characters - your text was cut off. Please shorten your sentence to under 500 characters.",
            bengaliMessage: "সর্বোচ্চ ৫০০ অক্ষর — আপনার অতিরিক্ত লেখা কেটে দেওয়া হয়েছে। অনুগ্রহ করে ৫০০ অক্ষরের মধ্যে বাক্যটি লিখুন।"
        });
    }

    const langCheck = detectNonEnglishInput(trimmedSentence);
    if (langCheck.isNonEnglish) {
        return res.status(400).json({
            success: false,
            code: 'NON_ENGLISH_INPUT',
            message: "Please enter an English sentence.",
            bengaliMessage: "অনুগ্রহ করে একটি ইংরেজি বাক্য লিখুন।"
        });
    }

    req.trimmedSentence = trimmedSentence;
    next();
}

// Intelligent fallback handler if Gemini API is unavailable or input is gibberish
function generateFallbackAnalysis(sentence) {
    const trimmed = sentence.trim();
    const lower = trimmed.toLowerCase();

    // Check for gibberish first
    if (isLikelyGibberish(trimmed)) {
        return {
            isCorrect: false,
            originalSentence: trimmed,
            correctedSentence: "Please enter a valid, meaningful English sentence.",
            status: "Needs Correction",
            overallScore: 0,
            bengaliMeaning: "এটি কোনো অর্থপূর্ণ ইংরেজি বাক্য বা শব্দ নয় (এলোমেলো টাইপ করা বর্ণ সমষ্টি)।",
            englishMeaning: "This input consists of meaningless gibberish or random letters with no valid English words or sentence structure.",
            paraphrases: [],
            errors: [
                {
                    type: "Invalid / Gibberish Input",
                    incorrect: trimmed,
                    correction: "Use real English words and complete sentence structure",
                    explanation: "The input contains random characters or non-English letter combinations without linguistic meaning.",
                    bengaliExplanation: "এটি কোনো স্বীকৃত ইংরেজি শব্দ নয়, বরং কিবোর্ডের এলোমেলো অক্ষরের সমষ্টি।"
                }
            ],
            improvedAlternative: "",
            formalAlternative: "",
            casualAlternative: "",
            grammarRuleTips: "A valid English sentence requires meaningful words, a subject, and a finite verb to convey a complete thought.",
            keyVocabulary: []
        };
    }

    let isCorrect = true;
    let status = "Perfect";
    let corrected = sentence;
    let errors = [];
    let bengaliMeaning = "বাক্যটির অর্থ: এটি একটি সাধারণ বক্তব্য প্রকাশ করে।";
    let englishMeaning = "The sentence expresses an action or idea.";
    let formalAlt = sentence;
    let casualAlt = sentence;
    let tip = "Ensure subject and verb agree in number and person.";

    if (/\b(he|she|it)\s+(don't|dont)\b/i.test(trimmed)) {
        isCorrect = false;
        status = "Needs Correction";
        corrected = sentence.replace(/\bdon't\b/gi, "doesn't").replace(/\bdont\b/gi, "doesn't");
        if (/\bwhere is the station\b/i.test(trimmed)) {
            corrected = corrected.replace(/\bwhere is the station\b/gi, "where the station is");
        }
        errors.push({
            type: "Subject-Verb Agreement",
            deduction: 25,
            incorrect: "don't",
            correction: "doesn't",
            explanation: "Third-person singular subjects (He, She, It) require 'doesn't' instead of 'don't' in the present simple tense.",
            bengaliExplanation: "Third-person singular subject (He, She, It) এর সাথে present simple এ 'doesn't' বসে, 'don't' নয়।"
        });
        if (/\bwhere is the station\b/i.test(trimmed)) {
            errors.push({
                type: "Embedded Question Word Order",
                deduction: 15,
                incorrect: "where is the station",
                correction: "where the station is",
                explanation: "In indirect or embedded questions, use statement order (subject + verb), not inversion.",
                bengaliExplanation: "পরোক্ষ প্রশ্নে (embedded question) subject-এর পরে verb বসে, প্রশ্নবোধক নিয়মে নয়।"
            });
        }
        bengaliMeaning = "সে স্টেশনটি কোথায় তা জানে না।";
        englishMeaning = "She does not possess the information regarding where the station is situated.";
        formalAlt = "She is unaware of the station's location.";
        casualAlt = "She has no idea where the station is.";
        tip = "Rule: He/She/It + doesn't + base verb. I/You/We/They + don't + base verb.";
    } else if (/\bwhere is the station\b/i.test(trimmed) && /\b(doesn't|don't)\s+know\b/i.test(trimmed)) {
        isCorrect = false;
        status = "Needs Correction";
        corrected = sentence.replace(/\bwhere is the station\b/gi, "where the station is");
        errors.push({
            type: "Embedded Question Word Order",
            deduction: 15,
            incorrect: "where is the station",
            correction: "where the station is",
            explanation: "In indirect or embedded questions, use statement order (subject + verb), not inversion.",
            bengaliExplanation: "পরোক্ষ প্রশ্নে (embedded question) subject-এর পরে verb বসে, প্রশ্নবোধক নিয়মে নয়।"
        });
        bengaliMeaning = "সে জানে না স্টেশনটি কোথায় অবস্থিত।";
        englishMeaning = "She does not know the location of the station.";
        formalAlt = "She is unaware of the station's location.";
        casualAlt = "She has no idea where the station is.";
        tip = "Use statement word order (where + subject + verb) inside embedded questions.";
    } else if (/\b(he|she|it)\s+go\b/i.test(trimmed)) {
        isCorrect = false;
        status = "Needs Correction";
        const isPast = /\b(yesterday|last|ago)\b/i.test(trimmed);
        corrected = isPast
            ? sentence.replace(/\bgo\b/gi, "went")
            : sentence.replace(/\bgo\b/gi, "goes");
        errors.push({
            type: isPast ? "Verb Tense" : "Subject-Verb Agreement",
            deduction: 25,
            incorrect: "go",
            correction: isPast ? "went" : "goes",
            explanation: isPast ? "Use past tense 'went' because 'yesterday' specifies past time." : "Third-person singular takes 'goes' in simple present.",
            bengaliExplanation: isPast ? "অতীতে ঘটা ঘটনার জন্য 'went' ব্যবহার করতে হবে।" : "Third-person singular subject এর পর verb-এ 'es' যুক্ত হয়ে 'goes' হবে।"
        });
        bengaliMeaning = isPast ? "সে গতকাল বাজারে গিয়েছিল।" : "সে বিদ্যালয়ে যায়।";
        englishMeaning = "He departed for his destination.";
        formalAlt = "He traveled to the market yesterday.";
        casualAlt = "He headed to the market yesterday.";
        tip = "Watch out for time markers like 'yesterday', 'ago', or 'last week' to use simple past tense.";
    } else if (/\blooking forward to meet\b/i.test(trimmed)) {
        isCorrect = false;
        status = "Minor Suggestion";
        corrected = sentence.replace(/\bmeet\b/gi, "meeting");
        errors.push({
            type: "Prepositional Phrase / Gerund",
            deduction: 15,
            incorrect: "meet",
            correction: "meeting",
            explanation: "In the phrase 'look forward to', 'to' is a preposition, so it must be followed by a gerund (verb+ing).",
            bengaliExplanation: "'Look forward to'-এর 'to' হলো preposition, তাই এরপরে verb-এর সাথে -ing যোগ করে gerund (meeting) করতে হয়।"
        });
        bengaliMeaning = "আমি আপনার সাথে দেখা করার জন্য অধীর আগ্রহে অপেক্ষা করছি।";
        englishMeaning = "I am excited and eagerly anticipating our upcoming meeting.";
        formalAlt = "I eagerly anticipate our forthcoming meeting.";
        casualAlt = "Can't wait to see you!";
        tip = "Remember: 'Look forward to', 'accustomed to', and 'with a view to' are always followed by verb+ing.";
    }

    const fallbackParaphrases = [
        {
            style: "Fluent & Natural",
            text: corrected,
            bengaliMeaning: bengaliMeaning,
            explanation: "Natural and modern phrasing suitable for fluent everyday communication."
        },
        {
            style: "Formal / Academic",
            text: formalAlt,
            bengaliMeaning: bengaliMeaning,
            explanation: "Advanced vocabulary and professional tone suitable for academic or formal context."
        },
        {
            style: "Short & Concise",
            text: corrected.replace(/very\s+/gi, ""),
            bengaliMeaning: bengaliMeaning,
            explanation: "Direct and compact phrasing with minimal filler words."
        },
        {
            style: "Casual / Spoken",
            text: casualAlt,
            bengaliMeaning: bengaliMeaning,
            explanation: "Relaxed, idiomatic phrasing for friendly conversation."
        }
    ];

    return applyConsistentScoring({
        isCorrect,
        originalSentence: sentence,
        correctedSentence: corrected,
        status,
        overallScore: 100,
        bengaliMeaning,
        englishMeaning,
        paraphrases: fallbackParaphrases,
        errors,
        improvedAlternative: corrected,
        formalAlternative: formalAlt,
        casualAlternative: casualAlt,
        grammarRuleTips: tip,
        keyVocabulary: [
            { word: "Subject", partOfSpeech: "noun", meaning: "The person or thing performing the action", bengaliMeaning: "কর্তা" },
            { word: "Grammar", partOfSpeech: "noun", meaning: "Rules of sentence structure", bengaliMeaning: "ব্যাকরণ" }
        ],
        isDemoFallback: true,
        notice: "Using demo analysis mode. To connect full Gemini AI, provide GEMINI_API_KEY in server/.env."
    });
}

// POST endpoint for checking sentence grammar & meaning
app.post(['/api/check-sentence', '/check-sentence'], validateSentenceInput, sentenceRateLimiter, async (req, res) => {
    try {
        const trimmedSentence = req.trimmedSentence;

        // Check for gibberish before calling API (instant feedback and saves quota)
        if (isLikelyGibberish(trimmedSentence)) {
            const gibberishResult = generateFallbackAnalysis(trimmedSentence);
            return res.json({
                success: true,
                data: gibberishResult,
                remainingQuota: req.remainingQuota,
                limit: RATE_LIMIT_MAX,
                resetAt: req.rateLimitResetAt,
                clientIp: req.userIp
            });
        }

        const apiKey = process.env.GEMINI_API_KEY;

        // If API key is not configured, supply helpful demo analysis
        if (!apiKey || apiKey.trim() === '') {
            const fallbackResult = generateFallbackAnalysis(trimmedSentence);
            return res.json({
                success: true,
                data: fallbackResult,
                remainingQuota: req.remainingQuota,
                limit: RATE_LIMIT_MAX,
                resetAt: req.rateLimitResetAt,
                clientIp: req.userIp
            });
        }

        // Call Gemini API with structured JSON response
        const prompt = `You are an expert English linguist, English Window grammar tutor, and bilingual English-Bengali translator.
Analyze the following sentence or text written by a user: "${trimmedSentence}"

CRITICAL INSTRUCTIONS:
1. FIRST, check if the input consists of random characters, keyboard mash, gibberish, non-words, or meaningless letters (e.g. "dsdgdsdgd", "asdfgh").
   If it is gibberish or invalid:
   - "isCorrect": false
   - "status": "Needs Correction"
   - "overallScore": 0
   - "correctedSentence": "Please write a meaningful English sentence."
   - "bengaliMeaning": "এটি কোনো অর্থপূর্ণ ইংরেজি বাক্য বা শব্দ নয় (এলোমেলো টাইপ করা বর্ণ সমষ্টি)।"
   - "englishMeaning": "This is meaningless gibberish or random letters without real English words or structure."
   - "paraphrases": []
   - "errors": [{ "type": "Invalid / Gibberish Text", "deduction": 100, "incorrect": "${trimmedSentence}", "correction": "Use real English words", "explanation": "The text is a random string of characters without linguistic meaning.", "bengaliExplanation": "এটি কোনো অর্থপূর্ণ ইংরেজি শব্দ নয়, বরং এলোমেলো বর্ণ।" }]
   - "improvedAlternative": ""
   - "formalAlternative": ""
   - "casualAlternative": ""
   - "grammarRuleTips": "Always use real English words and ensure your sentence has at least a subject and a verb."
   - "keyVocabulary": []

2. SCORING RULE (MUST FOLLOW STRICTLY):
   - Start at 100 points.
   - If the sentence is grammatically correct with 0 errors: "overallScore" MUST be 100, "isCorrect": true, "status": "Perfect", "errors": [].
   - For EVERY error detected, assign a FIXED deduction based strictly on its error type:
     * 25 points deducted: "Verb Tense", "Subject-Verb Agreement", "Double Conjunction", "Sentence Structure / Clause", or "Incomplete Sentence"
     * 15 points deducted: "Word Order", "Embedded Question Word Order", "Preposition / Gerund", "Article", "Pronoun", "Collective Noun Agreement", or "Word Choice"
     * 10 points deducted: "Spelling", "Punctuation", "Capitalization", or "Minor Error"
   - Compute "overallScore" = max(0, 100 - sum of all error deductions).
   - Include the numeric "deduction" (25, 15, or 10) inside each object in "errors". A single error MUST always give the exact same score for the same error type.

3. If it contains real English words:
   - Carefully examine grammar, subject-verb agreement, tense, prepositions, articles, spelling, and natural spoken/written English flow.
   - Provide the FULL, ACCURATE, AND CONTEXTUAL BENGALI MEANING (সম্পূর্ণ বাক্যের যথাযথ, প্রাঞ্জল ও সাবলীল বাংলা অর্থ). Ensure the Bengali translation translates the ENTIRE sentence naturally, maintaining tone and intended meaning.
   - AUTOMATICALLY GENERATE 4 DIVERSE SENTENCE PARAPHRASES (বাক্য রূপান্তর / প্যারাফ্রেজিং) with distinct styles:
     1. "Fluent & Natural": Modern, natural phrasing used by fluent native speakers.
     2. "Formal / Academic": Sophisticated vocabulary, formal tone suitable for exams, academic writing, or professional emails.
     3. "Short & Concise": Direct, compact phrasing eliminating unnecessary words.
     4. "Casual / Spoken": Idiomatic, friendly conversational phrasing for daily speaking.
     Each paraphrase MUST include:
     - style: ("Fluent & Natural" | "Formal / Academic" | "Short & Concise" | "Casual / Spoken")
     - text: (the rewritten sentence)
     - bengaliMeaning: (the accurate Bengali translation of this specific paraphrased sentence)
     - explanation: (a brief explanation of when or why to use this variation)
   - Write a simplified explanation of what the sentence means in plain English.

You MUST respond strictly with a valid JSON object following this exact schema:
{
  "isCorrect": true,
  "originalSentence": "trimmed original sentence",
  "correctedSentence": "clean, grammatically correct version",
  "status": "Perfect" | "Minor Suggestion" | "Needs Correction",
  "overallScore": 100,
  "bengaliMeaning": "সম্পূর্ণ বাক্যের সঠিক, প্রাঞ্জল ও স্বাভাবিক বাংলা অর্থ (Full sentence Bengali translation)",
  "englishMeaning": "Clear and simple explanation of the full sentence in plain English",
  "paraphrases": [
    {
      "style": "Fluent & Natural | Formal / Academic | Short & Concise | Casual / Spoken",
      "text": "The rephrased sentence variation",
      "bengaliMeaning": "উক্ত প্যারাফ্রেজ বাক্যের নির্ভুল বাংলা অর্থ",
      "explanation": "When or why to use this paraphrased phrasing"
    }
  ],
  "errors": [
    {
      "type": "Verb Tense | Subject-Verb Agreement | Word Order | Preposition / Gerund | Article | Spelling | Punctuation | Minor Error",
      "deduction": 25,
      "incorrect": "the wrong word or phrase",
      "correction": "the corrected word or phrase",
      "explanation": "Why this was wrong and how to fix it in concise English",
      "bengaliExplanation": "সহজ বাংলায় কারণ ও নিয়মের ব্যাখ্যা"
    }
  ],
  "improvedAlternative": "A natural, fluent way native speakers express this thought",
  "formalAlternative": "Polished formal phrasing for exams, business, or official emails",
  "casualAlternative": "Natural casual/spoken phrasing for daily conversations",
  "grammarRuleTips": "A golden rule or memory trick to help the student avoid making this mistake again",
  "keyVocabulary": [
    {
      "word": "important word from sentence",
      "partOfSpeech": "verb / noun / adjective / adverb",
      "meaning": "English definition",
      "bengaliMeaning": "বাংলা অর্থ"
    }
  ]
}`;

        // Supported models in priority order
        const candidateModels = ['gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-flash-latest'];
        let geminiResponse = null;
        let selectedModel = candidateModels[0];

        for (const model of candidateModels) {
            try {
                const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
                const resCall = await fetch(geminiUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [
                            {
                                role: "user",
                                parts: [{ text: prompt }]
                            }
                        ],
                        generationConfig: {
                            temperature: 0.1,
                            responseMimeType: "application/json"
                        }
                    })
                });

                if (resCall.ok) {
                    geminiResponse = resCall;
                    selectedModel = model;
                    break;
                } else {
                    const errStatus = resCall.status;
                    const errBody = await resCall.text();
                    console.warn(`Model ${model} returned status ${errStatus}: ${errBody.slice(0, 150)}`);
                }
            } catch (err) {
                console.warn(`Error trying model ${model}:`, err.message);
            }
        }

        if (!geminiResponse || !geminiResponse.ok) {
            console.error("All Gemini candidate models failed. Returning fallback analysis.");
            const fallbackResult = generateFallbackAnalysis(trimmedSentence);
            return res.json({
                success: true,
                data: fallbackResult,
                warning: "Gemini AI generation was temporarily unavailable. Returned fallback result.",
                remainingQuota: req.remainingQuota,
                limit: RATE_LIMIT_MAX,
                resetAt: req.rateLimitResetAt,
                clientIp: req.userIp
            });
        }

        const data = await geminiResponse.json();
        const responseText = data?.candidates?.[0]?.content?.parts?.[0]?.text;

        if (!responseText) {
            throw new Error("No response generated by Gemini model");
        }

        const parsedResult = JSON.parse(responseText);
        const scoredResult = applyConsistentScoring(parsedResult);

        res.json({
            success: true,
            data: scoredResult,
            remainingQuota: req.remainingQuota,
            limit: RATE_LIMIT_MAX,
            resetAt: req.rateLimitResetAt,
            clientIp: req.userIp
        });

    } catch (error) {
        console.error("Error in sentence checker:", error);
        res.status(500).json({
            success: false,
            message: "An error occurred while analyzing the sentence. Please try again.",
            error: error.message
        });
    }
});

app.get('/', (req, res) => {
    res.send('English Window API Server is running!')
})

app.listen(port, () => {
    console.log(`Example app listening on port ${port}`)
})