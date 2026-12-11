const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const app = express();
const port = process.env.PORT || 5000;

// middleware
app.use(cors());

app.use(express.json({ limit: '25mb' }));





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
// SHARED IP-BASED RATE LIMITER (BUCKETED)
// ==========================================
const rateLimitMap = new Map();
const RATE_LIMIT_WINDOW_MS = parseInt(process.env.RATE_LIMIT_WINDOW_MS, 10) || 15 * 60 * 1000; // 15 minutes default
const RATE_LIMIT_MAX = parseInt(process.env.RATE_LIMIT_MAX, 10) || 15; // 15 requests default

// IELTS Speaking Test quota: 5 speaking tests per user IP per hour (single changeable config)
function normalizeMistakeType(rawType) {
    const cleaned = String(rawType || 'grammar')
        .replace(/[\[\]\s]/g, '')
        .toLowerCase();
    if (cleaned === 'grammar' || cleaned === 'grammatical') return 'grammar';
    if (cleaned === 'vocabulary' || cleaned === 'vocab' || cleaned === 'lexical') return 'vocabulary';
    if (['coherence', 'idea', 'pronunciation'].includes(cleaned)) return cleaned;
    return 'grammar';
}

const SPEAKING_RATE_LIMIT_WINDOW_MS = parseInt(process.env.SPEAKING_RATE_LIMIT_WINDOW_MS, 10) || 60 * 60 * 1000; // 60 minutes default
const SPEAKING_RATE_LIMIT_MAX = parseInt(process.env.SPEAKING_RATE_LIMIT_MAX, 10) || 5; // 5 tests/hour default

function getClientIp(req) {
    const forwarded = req.headers['x-forwarded-for'];
    if (forwarded) {
        return forwarded.split(',')[0].trim();
    }
    return req.socket?.remoteAddress || req.ip || '127.0.0.1';
}

function cleanupStaleRateLimitRecords(maxWindowMs) {
    if (rateLimitMap.size > 2000) {
        const now = Date.now();
        for (const [key, value] of rateLimitMap.entries()) {
            const win = value.windowMs || maxWindowMs;
            if (now - value.startTime > win) {
                rateLimitMap.delete(key);
            }
        }
    }
}

function getBucketQuotaStatus(bucketKey, clientIp, maxLimit, windowMs) {
    const storageKey = `${bucketKey}:${clientIp}`;
    const now = Date.now();
    const record = rateLimitMap.get(storageKey);

    let remaining = maxLimit;
    let minutesRemaining = Math.round(windowMs / 60000);
    let resetAt = null;

    if (record && (now - record.startTime <= windowMs)) {
        remaining = Math.max(0, maxLimit - record.count);
        minutesRemaining = Math.max(1, Math.ceil((windowMs - (now - record.startTime)) / 60000));
        resetAt = record.startTime + windowMs;
    }

    return {
        ip: clientIp,
        limit: maxLimit,
        remaining,
        windowMinutes: Math.round(windowMs / 60000),
        resetAt,
        retryAfterMinutes: remaining === 0 ? minutesRemaining : 0
    };
}

function consumeBucketQuota(bucketKey, clientIp, maxLimit, windowMs) {
    const storageKey = `${bucketKey}:${clientIp}`;
    const now = Date.now();

    cleanupStaleRateLimitRecords(windowMs);

    let record = rateLimitMap.get(storageKey);
    if (!record || (now - record.startTime > windowMs)) {
        record = { count: 1, startTime: now, windowMs };
        rateLimitMap.set(storageKey, record);
    } else {
        record.count += 1;
    }

    const timeElapsed = now - record.startTime;
    const timeRemainingMs = Math.max(0, windowMs - timeElapsed);
    const minutesRemaining = Math.max(1, Math.ceil(timeRemainingMs / 60000));
    const remainingRequests = Math.max(0, maxLimit - record.count);
    const resetAt = record.startTime + windowMs;

    return {
        exceeded: record.count > maxLimit,
        remaining: remainingRequests,
        limit: maxLimit,
        minutesRemaining,
        resetAt
    };
}

function sentenceRateLimiter(req, res, next) {
    const clientIp = getClientIp(req);
    const result = consumeBucketQuota('sentence-checker', clientIp, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS);

    res.setHeader('X-RateLimit-Limit', result.limit);
    res.setHeader('X-RateLimit-Remaining', result.remaining);
    res.setHeader('X-RateLimit-Reset', Math.ceil(result.resetAt / 1000));

    if (result.exceeded) {
        return res.status(429).json({
            success: false,
            error: 'RATE_LIMIT_EXCEEDED',
            message: `You have reached the limit of ${result.limit} sentence checks per 15 minutes for your IP. Please try again in about ${result.minutesRemaining} minute${result.minutesRemaining > 1 ? 's' : ''}.`,
            limit: result.limit,
            remaining: 0,
            retryAfterMinutes: result.minutesRemaining,
            resetAt: result.resetAt
        });
    }

    req.userIp = clientIp;
    req.remainingQuota = result.remaining;
    req.rateLimitResetAt = result.resetAt;
    next();
}

// Endpoint to inspect current quota for client IP (Sentence Checker)
app.get(['/api/check-sentence/quota', '/check-sentence/quota'], (req, res) => {
    const clientIp = getClientIp(req);
    const status = getBucketQuotaStatus('sentence-checker', clientIp, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS);

    res.json({
        success: true,
        ...status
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

        // Supported models in priority order: start with 500-RPD gemini-3.5-flash-lite (recommended by Google over legacy 2.5-flash)
        const candidateModels = [
            'gemini-3.5-flash-lite',
            'gemini-3.8-flash',
            'gemini-3.6-flash',
            'gemini-3.5-flash',
            'gemini-flash-latest',
            'gemini-3-flash-preview'
        ];
        let geminiResponse = null;
        let selectedModel = candidateModels[0];

        for (const model of candidateModels) {
            if (unavailableModels.has(model) || isModelInCooldown(model)) continue;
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
                    if (errStatus === 404) {
                        markModelUnavailable(model);
                    } else if (errStatus === 429) {
                        markModelRateLimited(model, errBody);
                    } else if (errStatus === 503) {
                        markModelOverloaded(model);
                    }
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

// ==========================================
// IELTS SPEAKING TEST AI BACKEND ROUTES
// ==========================================
// Prefer 500-RPD gemini-3.5-flash-lite first (legacy gemini-2.5-flash returns 404 for new keys), then 3.x Flash fallbacks
const SPEAKING_FLASH_MODELS = [
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
    'gemini-3.6-flash',
    'gemini-3.5-flash',
    'gemini-flash-latest',
    'gemini-3-flash-preview'
];
const SPEAKING_TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts'];
const SPEAKING_VOICE_NAME = 'Kore'; // Single consistent standard English examiner voice
const SPEAKING_MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
const SPEAKING_MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB per answer
const SPEAKING_MAX_QUESTIONS = 30;
const SPEAKING_MAX_RECORDING_SECONDS = 180; // 3 minutes max per answer
const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_AUDIO_MIME_PREFIXES = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/aac', 'audio/mp3'];

// Track models returning HTTP 429/503 or HTTP 404 so subsequent calls skip straight to healthy models
const modelCooldownUntil = new Map();
const unavailableModels = new Set();

function isModelInCooldown(model) {
    const until = modelCooldownUntil.get(model);
    if (!until) return false;
    if (Date.now() >= until) {
        modelCooldownUntil.delete(model);
        return false;
    }
    return true;
}

function markModelRateLimited(model, errText = '') {
    // Daily quota exhausted -> 30 min cooldown; short RPM spike -> 2 min cooldown
    const isDaily = /per day|daily|limit:\s*20\b/i.test(errText);
    const cooldownMs = isDaily ? 30 * 60 * 1000 : 2 * 60 * 1000;
    modelCooldownUntil.set(model, Date.now() + cooldownMs);
}

function markModelOverloaded(model) {
    modelCooldownUntil.set(model, Date.now() + 60 * 1000);
}

function markModelUnavailable(model) {
    unavailableModels.add(model);
}

// In-memory cache of synthesized examiner audio (keyed by exact spoken text, capped at 200 items)
const ttsAudioCache = new Map();

function pcmToWavBuffer(pcmBuffer, sampleRate = 24000, numChannels = 1, bitDepth = 16) {
    const byteRate = (sampleRate * numChannels * bitDepth) / 8;
    const blockAlign = (numChannels * bitDepth) / 8;
    const dataSize = pcmBuffer.length;
    const header = Buffer.alloc(44);

    header.write('RIFF', 0);
    header.writeUInt32LE(36 + dataSize, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16); // PCM chunk size
    header.writeUInt16LE(1, 20);  // PCM format
    header.writeUInt16LE(numChannels, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(byteRate, 28);
    header.writeUInt16LE(blockAlign, 32);
    header.writeUInt16LE(bitDepth, 34);
    header.write('data', 36);
    header.writeUInt32LE(dataSize, 40);

    return Buffer.concat([header, pcmBuffer]);
}

function estimateBase64Bytes(base64Str) {
    if (!base64Str || typeof base64Str !== 'string') return 0;
    const cleaned = base64Str.replace(/^data:[^;]+;base64,/, '').replace(/\s/g, '');
    const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor((cleaned.length * 3) / 4) - padding);
}

function stripBase64Prefix(dataStr) {
    if (!dataStr || typeof dataStr !== 'string') return '';
    return dataStr.replace(/^data:[^;]+;base64,/, '').trim();
}

function roundToHalfBand(val) {
    const num = Number(val);
    if (!Number.isFinite(num)) return null;
    const clamped = Math.min(9, Math.max(0, num));
    const whole = Math.floor(clamped);
    const frac = clamped - whole;
    if (frac + 1e-9 >= 0.75) return Math.min(9, whole + 1);
    if (frac + 1e-9 >= 0.25) return Math.min(9, whole + 0.5);
    return whole;
}

function normalizeForQuoteMatch(text) {
    return String(text || '')
        .toLowerCase()
        .replace(/[^a-z0-9'\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function isQuotePresentInTranscripts(quote, normalizedTranscript) {
    if (!normalizedTranscript) return true;
    const segments = String(quote || '')
        .split(/\.{2,}|…/)
        .map(normalizeForQuoteMatch)
        .filter(Boolean);
    if (segments.length === 0) return false;
    return segments.every(seg => normalizedTranscript.includes(seg));
}

async function callGeminiFlash({ apiKey, contents, systemInstruction, temperature = 0.2, responseMimeType = null }) {
    let lastStatus = 500;
    let lastError = 'Gemini Flash call failed';
    let sawRateLimit = false;

    const availableModels = SPEAKING_FLASH_MODELS.filter(m => !unavailableModels.has(m));
    const pool = availableModels.length > 0 ? availableModels : SPEAKING_FLASH_MODELS;
    const activeModels = pool.filter(m => !isModelInCooldown(m));
    const modelsToTry = activeModels.length > 0 ? activeModels : pool;

    for (const model of modelsToTry) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 45000);
        try {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
            const generationConfig = { temperature };
            if (responseMimeType) {
                generationConfig.responseMimeType = responseMimeType;
            }

            const body = {
                contents,
                generationConfig
            };

            if (systemInstruction) {
                body.systemInstruction = {
                    parts: [{ text: systemInstruction }]
                };
            }

            const resp = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                signal: controller.signal
            });

            if (resp.ok) {
                const json = await resp.json();
                const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
                if (text !== undefined && text !== null) {
                    return { ok: true, model, text };
                }
                lastError = `Empty response parts from ${model}`;
            } else {
                lastStatus = resp.status;
                const errText = await resp.text();
                console.error(`[SpeakingTest][${model}] HTTP ${resp.status}: ${errText.slice(0, 300)}`);
                if (resp.status === 404) {
                    markModelUnavailable(model);
                    lastError = `Model ${model} is not available for this API key`;
                } else if (resp.status === 429) {
                    sawRateLimit = true;
                    markModelRateLimited(model, errText);
                    lastError = 'The AI service is currently busy (rate limit). Please wait a moment and retry.';
                } else if (resp.status === 503) {
                    markModelOverloaded(model);
                    lastError = `Model ${model} is temporarily experiencing high demand`;
                } else {
                    lastError = `Model ${model} returned status ${resp.status}`;
                }
            }
        } catch (err) {
            console.error(`[SpeakingTest][${model}] Network/fetch error:`, err.message);
            lastError = err.message;
        } finally {
            clearTimeout(timeoutId);
        }
    }

    return {
        ok: false,
        status: sawRateLimit ? 429 : lastStatus,
        isRateLimited: sawRateLimit,
        error: lastError
    };
}

async function callGeminiTts({ apiKey, text }) {
    const cacheKey = text.trim();
    if (ttsAudioCache.has(cacheKey)) {
        return { ok: true, cached: true, ...ttsAudioCache.get(cacheKey) };
    }

    let lastStatus = 500;
    let sawRateLimit = false;
    let lastError = 'Gemini TTS unavailable';

    const availableTtsModels = SPEAKING_TTS_MODELS.filter(m => !unavailableModels.has(m));
    const ttsPool = availableTtsModels.length > 0 ? availableTtsModels : SPEAKING_TTS_MODELS;
    const activeTtsModels = ttsPool.filter(m => !isModelInCooldown(m));
    const ttsToTry = activeTtsModels.length > 0 ? activeTtsModels : ttsPool;

    for (const model of ttsToTry) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 35000);
        try {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
            const resp = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [
                        {
                            role: 'user',
                            parts: [
                                {
                                    text: cacheKey
                                }
                            ]
                        }
                    ],
                    generationConfig: {
                        responseModalities: ['AUDIO'],
                        speechConfig: {
                            voiceConfig: {
                                prebuiltVoiceConfig: {
                                    voiceName: SPEAKING_VOICE_NAME
                                }
                            }
                        }
                    }
                }),
                signal: controller.signal
            });

            if (resp.ok) {
                const json = await resp.json();
                const inline = json?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
                if (inline?.data) {
                    const mime = (inline.mimeType || '').toLowerCase();
                    let audioBase64 = inline.data;
                    let finalMimeType = inline.mimeType || 'audio/wav';

                    if (mime.includes('pcm') || mime.includes('l16') || !mime.includes('wav')) {
                        const rateMatch = mime.match(/rate=(\d+)/);
                        const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
                        const pcmBuf = Buffer.from(inline.data, 'base64');
                        const wavBuf = pcmToWavBuffer(pcmBuf, sampleRate, 1, 16);
                        audioBase64 = wavBuf.toString('base64');
                        finalMimeType = 'audio/wav';
                    }

                    const payload = { audioBase64, mimeType: finalMimeType, model };
                    if (ttsAudioCache.size >= 200) {
                        const firstKey = ttsAudioCache.keys().next().value;
                        ttsAudioCache.delete(firstKey);
                    }
                    ttsAudioCache.set(cacheKey, payload);
                    return { ok: true, cached: false, ...payload };
                }
                lastError = `No audio returned by ${model}`;
            } else {
                lastStatus = resp.status;
                const errText = await resp.text();
                console.error(`[SpeakingTest TTS][${model}] HTTP ${resp.status}: ${errText.slice(0, 250)}`);
                if (resp.status === 404) {
                    markModelUnavailable(model);
                } else if (resp.status === 429) {
                    sawRateLimit = true;
                    markModelRateLimited(model, errText);
                } else if (resp.status === 503) {
                    markModelOverloaded(model);
                }
                lastError = `TTS model ${model} returned status ${resp.status}`;
            }
        } catch (err) {
            console.error(`[SpeakingTest TTS][${model}] Error:`, err.message);
            lastError = err.message;
        } finally {
            clearTimeout(timeoutId);
        }
    }

    return {
        ok: false,
        status: sawRateLimit ? 429 : lastStatus,
        isRateLimited: sawRateLimit,
        error: lastError
    };
}

// 1. Check current hourly quota for IELTS Speaking Test (does NOT consume quota)
app.get(['/api/speaking-test/quota', '/speaking-test/quota'], (req, res) => {
    const clientIp = getClientIp(req);
    const status = getBucketQuotaStatus('speaking-test', clientIp, SPEAKING_RATE_LIMIT_MAX, SPEAKING_RATE_LIMIT_WINDOW_MS);
    res.json({
        success: true,
        ...status
    });
});

// 2. Start Speaking Test (ONLY endpoint that consumes 1 test from the hourly quota)
app.post(['/api/speaking-test/start', '/speaking-test/start'], (req, res) => {
    const { mode, totalQuestions } = req.body || {};
    const validModes = new Set(['full', 'part1', 'part2', 'part3']);

    if (!validModes.has(mode)) {
        return res.status(400).json({
            success: false,
            message: 'Please select a valid test mode (Full Test, Part 1, Part 2, or Part 3).'
        });
    }

    const count = Number(totalQuestions);
    if (!Number.isFinite(count) || count < 1) {
        return res.status(400).json({
            success: false,
            message: 'At least 1 question is required before starting the test.'
        });
    }

    if (count > SPEAKING_MAX_QUESTIONS) {
        return res.status(400).json({
            success: false,
            message: `Maximum ${SPEAKING_MAX_QUESTIONS} questions are allowed per speaking test (you provided ${count}). Please remove some questions.`
        });
    }

    const clientIp = getClientIp(req);
    const quotaResult = consumeBucketQuota('speaking-test', clientIp, SPEAKING_RATE_LIMIT_MAX, SPEAKING_RATE_LIMIT_WINDOW_MS);

    res.setHeader('X-RateLimit-Limit', quotaResult.limit);
    res.setHeader('X-RateLimit-Remaining', quotaResult.remaining);
    res.setHeader('X-RateLimit-Reset', Math.ceil(quotaResult.resetAt / 1000));

    if (quotaResult.exceeded) {
        return res.status(429).json({
            success: false,
            error: 'SPEAKING_RATE_LIMIT_EXCEEDED',
            message: `You have used your ${quotaResult.limit} speaking tests for this hour.`,
            limit: quotaResult.limit,
            remaining: 0,
            retryAfterMinutes: quotaResult.minutesRemaining,
            resetAt: quotaResult.resetAt
        });
    }

    return res.json({
        success: true,
        remainingQuota: quotaResult.remaining,
        limit: quotaResult.limit,
        resetAt: quotaResult.resetAt,
        retryAfterMinutes: 0
    });
});

// 3. Extract IELTS Speaking questions from uploaded photo(s) using Gemini Vision (NEVER consumes quota)
app.post(['/api/speaking-test/extract', '/speaking-test/extract'], async (req, res) => {
    try {
        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey || !apiKey.trim()) {
            return res.status(503).json({
                success: false,
                message: 'Gemini AI key is not configured on the server. Please enter your questions manually.'
            });
        }

        const { images } = req.body || {};
        if (!Array.isArray(images) || images.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Please attach at least one photo (JPG, PNG, or WebP) up to 10 MB.'
            });
        }

        if (images.length > 3) {
            return res.status(400).json({
                success: false,
                message: 'Maximum 3 photos can be extracted at once (one per part).'
            });
        }

        const imageParts = [];
        const partHints = [];

        for (let i = 0; i < images.length; i++) {
            const img = images[i];
            const mime = String(img?.mimeType || '').toLowerCase();
            const normalizedMime = mime === 'image/jpg' ? 'image/jpeg' : mime;

            if (!ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
                return res.status(400).json({
                    success: false,
                    message: 'Unsupported image format. Please upload JPG, PNG, or WebP images only.'
                });
            }

            const rawBase64 = stripBase64Prefix(img?.imageBase64);
            const byteSize = estimateBase64Bytes(rawBase64);
            if (!rawBase64 || byteSize === 0) {
                return res.status(400).json({
                    success: false,
                    message: 'The uploaded image file appears empty. Please try another photo.'
                });
            }
            if (byteSize > SPEAKING_MAX_IMAGE_BYTES) {
                return res.status(400).json({
                    success: false,
                    message: 'Image exceeds the 10 MB maximum file size limit. Please upload a smaller photo.'
                });
            }

            if (img?.targetPart) {
                partHints.push(`Image ${i + 1} is intended for ${img.targetPart}.`);
            }

            imageParts.push({
                inlineData: {
                    mimeType: normalizedMime,
                    data: rawBase64
                }
            });
        }

        const systemInstruction =
            'You extract IELTS Speaking questions from a photo of a book page. Return ONLY valid JSON, no markdown, no extra text. Preserve the exact wording of each question. Group questions into part1, part2 and part3. For Part 2, return the cue card topic as \'topic\' and each \'You should say\' line as an item in \'points\'. If a part is not visible in the image, return an empty array for it. If the image contains no IELTS Speaking questions, return {"found": false}.';

        const userInstruction =
            'Extract all IELTS Speaking questions visible in the provided photo(s) strictly matching this JSON schema:\n' +
            '{\n' +
            '  "found": true,\n' +
            '  "imageQualityNote": "clear | blurry | handwritten | low-light",\n' +
            '  "part1": [{ "topic": "Hometown", "questions": ["..."] }],\n' +
            '  "part2": { "topic": "...", "points": ["..."], "questions": [] },\n' +
            '  "part3": [{ "topic": "...", "questions": ["..."] }]\n' +
            '}\n' +
            (partHints.length > 0 ? `Part hints: ${partHints.join(' ')}\n` : '') +
            'If a part is absent, return an empty array ([]) for part1/part3 or {"topic": "", "points": [], "questions": []} for part2 (if Part 2 is an array when empty, handle cleanly). If no IELTS Speaking questions appear at all, return {"found": false}.';

        const aiResult = await callGeminiFlash({
            apiKey,
            systemInstruction,
            contents: [
                {
                    role: 'user',
                    parts: [{ text: userInstruction }, ...imageParts]
                }
            ],
            temperature: 0.1,
            responseMimeType: 'application/json'
        });

        if (!aiResult.ok) {
            return res.status(aiResult.isRateLimited ? 429 : 502).json({
                success: false,
                error: aiResult.isRateLimited ? 'GEMINI_RATE_LIMIT' : 'EXTRACTION_FAILED',
                message: aiResult.isRateLimited
                    ? 'The AI examiner service is busy right now (free-tier rate limit). Please wait a few seconds and retry — no test quota was used.'
                    : 'Could not extract questions from the photo. Please retry with a clearer photo or type your questions manually.'
            });
        }

        let parsed;
        try {
            parsed = JSON.parse(aiResult.text);
        } catch (parseErr) {
            console.error('[SpeakingTest] Extract JSON parse error:', parseErr.message, aiResult.text.slice(0, 200));
            return res.status(502).json({
                success: false,
                message: 'The photo extraction returned an unreadable format. Please retry or use manual entry.'
            });
        }

        if (!parsed || parsed.found === false) {
            return res.json({
                success: true,
                found: false,
                message: 'No IELTS Speaking questions were detected in this image. Please upload a clear IELTS Speaking page or enter questions manually.'
            });
        }

        // Normalize shape safely
        const part1 = Array.isArray(parsed.part1)
            ? parsed.part1
                  .map(g => ({
                      topic: String(g?.topic || 'Part 1 Topic').trim(),
                      questions: Array.isArray(g?.questions) ? g.questions.map(q => String(q).trim()).filter(Boolean) : []
                  }))
                  .filter(g => g.questions.length > 0)
            : [];

        let part2 = { topic: '', points: [], questions: [] };
        if (Array.isArray(parsed.part2)) {
            if (parsed.part2.length > 0 && typeof parsed.part2[0] === 'object') {
                const p2 = parsed.part2[0];
                part2 = {
                    topic: String(p2.topic || '').trim(),
                    points: Array.isArray(p2.points) ? p2.points.map(x => String(x).trim()).filter(Boolean) : [],
                    questions: Array.isArray(p2.questions) ? p2.questions.map(x => String(x).trim()).filter(Boolean) : []
                };
            }
        } else if (parsed.part2 && typeof parsed.part2 === 'object') {
            part2 = {
                topic: String(parsed.part2.topic || '').trim(),
                points: Array.isArray(parsed.part2.points) ? parsed.part2.points.map(x => String(x).trim()).filter(Boolean) : [],
                questions: Array.isArray(parsed.part2.questions) ? parsed.part2.questions.map(x => String(x).trim()).filter(Boolean) : []
            };
        }

        const part3 = Array.isArray(parsed.part3)
            ? parsed.part3
                  .map(g => ({
                      topic: String(g?.topic || 'Part 3 Discussion').trim(),
                      questions: Array.isArray(g?.questions) ? g.questions.map(q => String(q).trim()).filter(Boolean) : []
                  }))
                  .filter(g => g.questions.length > 0)
            : [];

        const totalFound =
            part1.reduce((acc, g) => acc + g.questions.length, 0) +
            (part2.topic || part2.points.length > 0 || part2.questions.length > 0 ? 1 : 0) +
            part3.reduce((acc, g) => acc + g.questions.length, 0);

        if (totalFound === 0) {
            return res.json({
                success: true,
                found: false,
                message: 'No readable IELTS Speaking questions were found in this photo. Please try a clearer image or enter questions manually.'
            });
        }

        return res.json({
            success: true,
            found: true,
            imageQualityNote: parsed.imageQualityNote || 'clear',
            part1,
            part2,
            part3
        });
    } catch (error) {
        console.error('[SpeakingTest] Unexpected extract error:', error);
        return res.status(500).json({
            success: false,
            message: 'An unexpected error occurred while reading the photo. Please try again — no test quota was used.'
        });
    }
});

// 4. Generate natural examiner speech via Gemini TTS (NEVER consumes test quota; cached per text)
app.post(['/api/speaking-test/tts', '/speaking-test/tts'], async (req, res) => {
    try {
        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey || !apiKey.trim()) {
            return res.status(503).json({
                success: false,
                message: 'Gemini API key is not configured.'
            });
        }

        const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
        if (!text || text.length > 1500) {
            return res.status(400).json({
                success: false,
                message: 'TTS text must be between 1 and 1500 characters.'
            });
        }

        const ttsResult = await callGeminiTts({ apiKey, text });
        if (!ttsResult.ok) {
            return res.status(ttsResult.isRateLimited ? 429 : 502).json({
                success: false,
                error: ttsResult.isRateLimited ? 'GEMINI_RATE_LIMIT' : 'TTS_FAILED',
                message: ttsResult.error
            });
        }

        return res.json({
            success: true,
            audioBase64: ttsResult.audioBase64,
            mimeType: ttsResult.mimeType,
            cached: ttsResult.cached
        });
    } catch (error) {
        console.error('[SpeakingTest] TTS route error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to synthesize examiner voice.'
        });
    }
});

// 5. Official Gemini transcription of spoken audio answer (NEVER consumes test quota; does NOT store audio)
app.post(['/api/speaking-test/transcribe', '/speaking-test/transcribe'], async (req, res) => {
    try {
        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey || !apiKey.trim()) {
            return res.status(503).json({
                success: false,
                message: 'Gemini API key is not configured on the server.'
            });
        }

        const { audioBase64, mimeType, durationSeconds } = req.body || {};
        const duration = Number(durationSeconds || 0);
        if (duration > SPEAKING_MAX_RECORDING_SECONDS) {
            return res.status(400).json({
                success: false,
                message: `Recording exceeds the ${SPEAKING_MAX_RECORDING_SECONDS / 60}-minute maximum per answer.`
            });
        }

        const cleanMime = String(mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
        if (!ALLOWED_AUDIO_MIME_PREFIXES.some(p => cleanMime.startsWith(p))) {
            return res.status(400).json({
                success: false,
                message: 'Unsupported audio recording format.'
            });
        }

        const rawAudio = stripBase64Prefix(audioBase64);
        const audioBytes = estimateBase64Bytes(rawAudio);
        if (!rawAudio || audioBytes < 200) {
            return res.status(400).json({
                success: false,
                code: 'EMPTY_AUDIO',
                message: 'The audio recording was empty or too quiet. Please record your answer again.'
            });
        }
        if (audioBytes > SPEAKING_MAX_AUDIO_BYTES) {
            return res.status(400).json({
                success: false,
                message: 'Audio file exceeds the 10 MB per-answer limit.'
            });
        }

        const aiResult = await callGeminiFlash({
            apiKey,
            contents: [
                {
                    role: 'user',
                    parts: [
                        {
                            text: 'Transcribe the candidate speech verbatim as spoken. Preserve hesitations or natural phrasing where helpful, and if mixed Bengali and English words are spoken, transcribe both accurately (transliterating or noting non-English words). If the audio contains only silence or unintelligible background noise with no speech, return exactly: [SILENT]'
                        },
                        {
                            inlineData: {
                                mimeType: cleanMime,
                                data: rawAudio
                            }
                        }
                    ]
                }
            ],
            temperature: 0.1
        });

        if (!aiResult.ok) {
            return res.status(aiResult.isRateLimited ? 429 : 502).json({
                success: false,
                error: aiResult.isRateLimited ? 'GEMINI_RATE_LIMIT' : 'TRANSCRIBE_FAILED',
                message: aiResult.isRateLimited
                    ? 'The AI transcription service is busy right now (rate limit). Please tap Retry to transcribe your answer.'
                    : 'Could not transcribe your recorded audio. Please tap Retry.'
            });
        }

        const transcriptText = String(aiResult.text || '').trim();
        if (!transcriptText || transcriptText === '[SILENT]') {
            return res.json({
                success: true,
                isSilent: true,
                transcript: ''
            });
        }

        return res.json({
            success: true,
            isSilent: false,
            transcript: transcriptText
        });
    } catch (error) {
        console.error('[SpeakingTest] Transcribe route error:', error);
        return res.status(500).json({
            success: false,
            message: 'An error occurred while transcribing your audio. Please retry.'
        });
    }
});

// 6. Generate ONE follow-up question for Part 3 when answer is under 15 seconds (NEVER consumes test quota)
app.post(['/api/speaking-test/followup', '/speaking-test/followup'], async (req, res) => {
    try {
        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey || !apiKey.trim()) {
            return res.status(503).json({
                success: false,
                message: 'Gemini API key is not configured.'
            });
        }

        const question = String(req.body?.question || '').trim();
        const answerTranscript = String(req.body?.answerTranscript || '').trim();

        if (!question) {
            return res.status(400).json({
                success: false,
                message: 'Original question is required to generate a follow-up.'
            });
        }

        const systemInstruction =
            'You are an IELTS examiner. The candidate\'s last answer was too short. Ask ONE short, natural follow-up question (Why / How / Can you give an example?) based only on the question and answer given. Return only the question.';

        const aiResult = await callGeminiFlash({
            apiKey,
            systemInstruction,
            contents: [
                {
                    role: 'user',
                    parts: [
                        {
                            text: `Part 3 Question: "${question}"\nCandidate's Answer: "${answerTranscript || '(very brief response)'}"`
                        }
                    ]
                }
            ],
            temperature: 0.3
        });

        if (!aiResult.ok) {
            return res.status(aiResult.isRateLimited ? 429 : 502).json({
                success: false,
                error: aiResult.isRateLimited ? 'GEMINI_RATE_LIMIT' : 'FOLLOWUP_FAILED',
                message: aiResult.error
            });
        }

        const followUpQuestion = String(aiResult.text || '')
            .replace(/^["'\s]+|["'\s]+$/g, '')
            .trim();

        return res.json({
            success: true,
            question: followUpQuestion || 'Could you explain why you think that, or give a specific example?'
        });
    } catch (error) {
        console.error('[SpeakingTest] Follow-up route error:', error);
        return res.status(500).json({
            success: false,
            message: 'Could not generate follow-up question.'
        });
    }
});

// 7. Final IELTS Speaking evaluation & scoring (NEVER consumes extra quota; never stores audio/photo)
app.post(['/api/speaking-test/evaluate', '/speaking-test/evaluate'], async (req, res) => {
    try {
        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey || !apiKey.trim()) {
            return res.status(503).json({
                success: false,
                message: 'Gemini API key is not configured on the server.'
            });
        }

        const { mode, isTypedMode, items } = req.body || {};

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'At least one answered question is required for evaluation.'
            });
        }

        if (items.length > SPEAKING_MAX_QUESTIONS) {
            return res.status(400).json({
                success: false,
                message: `Maximum ${SPEAKING_MAX_QUESTIONS} questions are allowed per test.`
            });
        }

        // Validate every item's duration & audio size server-side before calling Gemini
        const evaluationParts = [];
        const transcriptBlocks = [];
        let totalInlineAudioBytes = 0;

        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const duration = Number(item?.durationSeconds || 0);
            if (!isTypedMode && duration > SPEAKING_MAX_RECORDING_SECONDS) {
                return res.status(400).json({
                    success: false,
                    message: `Answer ${i + 1} exceeds the 3-minute maximum length.`
                });
            }

            const partLabel = item?.part ? String(item.part).toUpperCase() : 'SPEAKING';
            const qText = String(item?.question || '').trim();
            const topicText = item?.topic ? ` (Topic: ${item.topic})` : '';
            const pointsText =
                Array.isArray(item?.points) && item.points.length > 0
                    ? `\nCue card points: ${item.points.join(' | ')}`
                    : '';
            const ansTranscript = String(item?.transcript || '').trim();

            transcriptBlocks.push(
                `Question ${i + 1} [${partLabel}${topicText}]: ${qText}${pointsText}\nCandidate Answer (${isTypedMode ? 'typed' : `${Math.round(duration)}s spoken`}): "${ansTranscript || '(no spoken content)'}"`
            );

            if (!isTypedMode && item?.audioBase64) {
                const rawAudio = stripBase64Prefix(item.audioBase64);
                const audioBytes = estimateBase64Bytes(rawAudio);
                if (audioBytes > SPEAKING_MAX_AUDIO_BYTES) {
                    return res.status(400).json({
                        success: false,
                        message: `Audio for Answer ${i + 1} exceeds the 10 MB maximum limit.`
                    });
                }

                // Keep combined inline audio safely under 18 MB for Gemini REST API
                if (rawAudio && audioBytes > 200 && totalInlineAudioBytes + audioBytes <= 18 * 1024 * 1024) {
                    totalInlineAudioBytes += audioBytes;
                    const cleanMime = String(item?.mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
                    if (ALLOWED_AUDIO_MIME_PREFIXES.some(p => cleanMime.startsWith(p))) {
                        evaluationParts.push({ text: `[Spoken audio for Question ${i + 1}]` });
                        evaluationParts.push({
                            inlineData: {
                                mimeType: cleanMime,
                                data: rawAudio
                            }
                        });
                    }
                }
            }
        }

        const systemInstruction =
            'You are a strict, accurate, and constructive IELTS Speaking Examiner. Score the candidate strictly using the official IELTS public band descriptors for: Fluency and Coherence, Lexical Resource, Grammatical Range and Accuracy, and Pronunciation. Be honest and specific - never inflate the score. Return ONLY valid JSON matching the requested schema.\n\n' +
            'CRITICAL QUALITY & CONSISTENCY RULES (MUST FOLLOW STRICTLY):\n' +
            '1. DYNAMIC FLUENCY & ZERO SELF-CONTRADICTIONS: Generate criteria.fluencyCoherence.summary 100% dynamically based on the actual candidate transcript' +
            (isTypedMode ? ' (coherence, idea development, cohesion, and progression).' : ', timing, and spoken audio.') +
            ' NEVER use generic, static, or boilerplate fluency openers (such as "speaks at length without hesitation", "speaks smoothly without noticeable effort", or fixed descriptor templates). First determine the candidate\'s true observed fluency from the actual evidence, then ensure all four criterion summaries (Fluency and Coherence, Lexical Resource, Grammatical Range and Accuracy, Pronunciation), strengths, and mistakes are 100% logically consistent with each other. Never state that the candidate spoke "without hesitation" or "smoothly" and then mention "notable pauses" or "hesitancy" in the same sentence or another section.\n' +
            '2. STRICT VERIFICATION OF GRAMMAR EXAMPLES: NEVER cite a grammatically correct, natural English phrase (such as "Today I would like to talk", "I am a big fan of", or "First of all") as an error or example of tense, article, or preposition mistakes. Every quoted snippet inside grammar.summary or mistakes MUST contain an actual, verifiable grammatical, lexical, collocation, coherence, or pronunciation error from the candidate\'s transcript. If a specific error type (like tense or articles) did not occur in the transcript, do NOT fabricate or mislabel a correct quote to force an example - state clearly what actually happened (e.g., "Tense usage is generally accurate, with minor slips in subject-verb agreement").\n' +
            '3. EXACT QUOTE MATCHING & CATEGORY TAGGING (Key Mistakes & Corrections): Only quote exact verbatim words/phrases spoken or typed by the candidate in CANDIDATE RESPONSES. Every item in mistakes MUST show what the candidate actually said (containing a real error) in "userSaid", a genuinely corrected version in "correction" (different from "userSaid"), and a concise, accurate grammatical/lexical reason in "explanation". Tag subject-verb agreement, tense, article, preposition, and pluralization errors strictly as [GRAMMAR] (output JSON "type": "grammar"), and only tag word-choice or collocation errors as [VOCABULARY] (output JSON "type": "vocabulary").\n' +
            '4. SCORE CALCULATION ACCURACY: Ensure overallBand equals the official IELTS rounded average of the scored individual criterion bands (.25 rounds up to .5, .75 rounds up to the next whole band).\n' +
            '5. SPEECH-TO-TEXT (STT) ARTIFACT AWARENESS: Keep in mind that spoken candidate transcripts come from automated Speech-to-Text (STT). Minor phonetic homophone substitutions or near-sounding word glitches (such as "owed" for "would", "are" for "were", or "sea" for "see") are likely transcription or pronunciation artifacts rather than genuine grammatical or tense errors.\n' +
            '- Do NOT penalize these STT glitches under Grammatical Range and Accuracy (criteria.grammar) or label them as tense/grammar mistakes (never tag them as [GRAMMAR] or [VOCABULARY]).\n' +
            '- If a word looks like an obvious STT homophone error (cross-checking the attached audio when present), either ignore it if the intended meaning is clear, or briefly mention it only as a mild pronunciation/clarity tip (output JSON "type": "pronunciation") without lowering the Grammar band score.';

        const promptText =
            `Test Mode: ${mode || 'Speaking Test'} | Input Mode: ${isTypedMode ? 'TYPED ANSWERS (NO AUDIO RECORDING)' : 'VOICE AUDIO + TRANSCRIPT'}\n\n` +
            `CANDIDATE RESPONSES:\n${transcriptBlocks.join('\n\n')}\n\n` +
            'Required JSON shape:\n' +
            '{\n' +
            '  "overallBand": 6.0,\n' +
            '  "criteria": {\n' +
            '    "fluencyCoherence": { "band": 6.0, "summary": "..." },\n' +
            '    "lexicalResource": { "band": 6.5, "summary": "..." },\n' +
            '    "grammar": { "band": 5.5, "summary": "..." },\n' +
            '    "pronunciation": { "band": 6.0, "summary": "..." }\n' +
            '  },\n' +
            '  "strengths": ["..."],\n' +
            '  "mistakes": [\n' +
            '    { "type": "grammar | vocabulary | coherence | idea | pronunciation", "question": "...", "userSaid": "exact verbatim quote with a real error", "correction": "corrected version", "explanation": "concise grammatical/lexical reason" }\n' +
            '  ],\n' +
            '  "nextBandPlan": { "targetBand": 6.5, "actions": ["concrete action 1", "..."] },\n' +
            '  "band7Plan": { "targetBand": 7.0, "actions": ["..."] },\n' +
            '  "improvedAnswer": { "question": "...", "original": "...", "improved": "..." }\n' +
            '}\n\n' +
            'Rules for the evaluation:\n' +
            '- List at most 10 genuine mistakes for Key Mistakes & Corrections - ONLY real, verifiable errors actually present in CANDIDATE RESPONSES. If fewer real mistakes exist (or zero), return only those real mistakes; never flag natural correct English.\n' +
            '- STRICT CATEGORY TAGGING RULE: Tag subject-verb agreement, tense, article, preposition, and pluralization errors strictly as [GRAMMAR] (JSON "type": "grammar"), and only tag word-choice or collocation errors as [VOCABULARY] (JSON "type": "vocabulary").\n' +
            '- Every mistake MUST have a verbatim quote from the transcript in "userSaid" that contains a real error, a corrected version in "correction", and a concise, accurate explanation.\n' +
            '- Write fluencyCoherence.summary 100% dynamically from the actual candidate transcript' +
            (isTypedMode ? ' (do not claim auditory pauses/hesitation when answers were typed).' : ' and audio') +
            ' - never use boilerplate phrases like "speaks at length without hesitation", and keep all four criterion summaries and strengths 100% consistent with zero contradictions.\n' +
            '- Compute overallBand from the scored criteria using official IELTS rounding (.25 -> .5, .75 -> next whole band).\n' +
            '- nextBandPlan actions must be concrete and practisable based on real patterns in the transcript, never generic advice like "practise more".\n' +
            '- improvedAnswer rewrites the candidate\'s weakest answer at Band 7.5 level, keeping their own ideas.\n' +
            '- If answers are very short or off-topic, score honestly and say so in the feedback - do not invent content.\n' +
            '- If mixed Bengali and English is present in a spoken answer, note it under Fluency and Coherence and score the English only.\n' +
            (isTypedMode
                ? '- IMPORTANT: This was a typed test without voice audio. Set criteria.pronunciation.band to null and explain in criteria.pronunciation.summary that pronunciation could not be assessed because answers were typed.'
                : '- Assess Pronunciation clarity and features directly from the provided spoken audio files, and cross-check audio before flagging homophone glitches so Speech-to-Text (STT) artifacts (e.g., "owed" for "would", "are" for "were", "sea" for "see") are never mislabeled as [GRAMMAR] or [VOCABULARY] errors.');

        const aiResult = await callGeminiFlash({
            apiKey,
            systemInstruction,
            contents: [
                {
                    role: 'user',
                    parts: [{ text: promptText }, ...evaluationParts]
                }
            ],
            temperature: 0.1,
            responseMimeType: 'application/json'
        });

        if (!aiResult.ok) {
            return res.status(aiResult.isRateLimited ? 429 : 502).json({
                success: false,
                error: aiResult.isRateLimited ? 'GEMINI_RATE_LIMIT' : 'EVALUATION_FAILED',
                message: aiResult.isRateLimited
                    ? 'The AI examiner is temporarily busy due to free-tier limits. Please wait a few seconds and click Retry — your recorded answers are still saved on screen.'
                    : 'Could not complete scoring right now. Please click Retry to score your answers.'
            });
        }

        let parsed;
        try {
            parsed = JSON.parse(aiResult.text);
        } catch (parseErr) {
            console.error('[SpeakingTest] Evaluation JSON parse error:', parseErr.message, aiResult.text.slice(0, 300));
            return res.status(502).json({
                success: false,
                message: 'The examiner returned an invalid response format. Please click Retry.'
            });
        }

        // Enforce IELTS half-band rounding & typed-mode pronunciation null rule
        const criteria = parsed.criteria || {};
        const fcBand = roundToHalfBand(criteria.fluencyCoherence?.band) ?? 5.0;
        const lrBand = roundToHalfBand(criteria.lexicalResource?.band) ?? 5.0;
        const grBand = roundToHalfBand(criteria.grammar?.band) ?? 5.0;
        const prBand = isTypedMode ? null : (roundToHalfBand(criteria.pronunciation?.band) ?? 5.0);

        const scoredBands = prBand === null ? [fcBand, lrBand, grBand] : [fcBand, lrBand, grBand, prBand];
        const computedOverall = roundToHalfBand(scoredBands.reduce((a, b) => a + b, 0) / scoredBands.length);

        const normalizedCombinedTranscript = normalizeForQuoteMatch(
            items.map(i => String(i?.transcript || '')).join(' ')
        );

        const normalizedMistakes = Array.isArray(parsed.mistakes)
            ? parsed.mistakes
                  .map(m => ({
                      type: normalizeMistakeType(m?.type),
                      question: String(m?.question || '').trim(),
                      userSaid: String(m?.userSaid || '').trim(),
                      correction: String(m?.correction || '').trim(),
                      explanation: String(m?.explanation || '').trim()
                  }))
                  .filter(m => {
                      if (!m.userSaid || !m.correction || !m.explanation) return false;
                      // Drop no-op suggestions where "correction" repeats the same text
                      if (normalizeForQuoteMatch(m.userSaid) === normalizeForQuoteMatch(m.correction)) {
                          return false;
                      }
                      // Verify quoted snippet actually appears in the candidate's transcripts
                      if (!isQuotePresentInTranscripts(m.userSaid, normalizedCombinedTranscript)) {
                          return false;
                      }
                      return true;
                  })
                  .slice(0, 10)
            : [];

        const nextBand = Math.min(9, computedOverall + 0.5);

        const normalizedResult = {
            overallBand: computedOverall,
            pronunciationScored: !isTypedMode,
            criteria: {
                fluencyCoherence: {
                    band: fcBand,
                    summary: String(criteria.fluencyCoherence?.summary || '')
                },
                lexicalResource: {
                    band: lrBand,
                    summary: String(criteria.lexicalResource?.summary || '')
                },
                grammar: {
                    band: grBand,
                    summary: String(criteria.grammar?.summary || '')
                },
                pronunciation: {
                    band: prBand,
                    summary: isTypedMode
                        ? 'Pronunciation not scored because this test was completed in typing mode.'
                        : String(criteria.pronunciation?.summary || '')
                }
            },
            strengths: Array.isArray(parsed.strengths) ? parsed.strengths.map(s => String(s)) : [],
            mistakes: normalizedMistakes,
            nextBandPlan: {
                targetBand: roundToHalfBand(parsed.nextBandPlan?.targetBand) ?? nextBand,
                actions: Array.isArray(parsed.nextBandPlan?.actions)
                    ? parsed.nextBandPlan.actions.map(a => String(a))
                    : []
            },
            band7Plan: {
                targetBand: 7.0,
                actions: Array.isArray(parsed.band7Plan?.actions)
                    ? parsed.band7Plan.actions.map(a => String(a))
                    : []
            },
            improvedAnswer: {
                question: String(parsed.improvedAnswer?.question || items[0]?.question || ''),
                original: String(parsed.improvedAnswer?.original || items[0]?.transcript || ''),
                improved: String(parsed.improvedAnswer?.improved || '')
            }
        };

        return res.json({
            success: true,
            data: normalizedResult
        });
    } catch (error) {
        console.error('[SpeakingTest] Evaluation unexpected error:', error);
        return res.status(500).json({
            success: false,
            message: 'An error occurred while scoring your test. Please click Retry.'
        });
    }
});

app.get('/', (req, res) => {
    res.send('English Window API Server is running!')
})

app.listen(port, () => {
    console.log(`Example app listening on port ${port}`)
})