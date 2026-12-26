# backend/language.py
# Answer language (English, Hindi or Tamil): which one a request asks for, the instruction added to AI prompts,
# and the fixed sentences the app writes itself (insight cards, data quality notes, suggested questions, chat replies).
# Column names and values are never translated, so they always match the data.
from typing import Annotated

from fastapi import Depends, Header

NAMES = {"en": "English", "hi": "Hindi", "ta": "Tamil"}


def _requested(x_answer_language: Annotated[str | None, Header()] = None) -> str:
    """The X-Answer-Language header; English when it is missing or not supported."""
    lang = (x_answer_language or "").strip().lower()
    return lang if lang in NAMES else "en"


# Endpoint parameter type: `lang: Lang`
Lang = Annotated[str, Depends(_requested)]


def instruction(lang: str, what: str = "your whole answer") -> str:
    """Added to a prompt so the AI writes in the chosen language. Empty for English."""
    if lang == "en":
        return ""
    return (f"\n\nWrite {what} in {NAMES[lang]}, in {NAMES[lang]} script, whatever language the question, the facts or earlier turns are in. "
            "Keep column names and data values exactly as they are in the data, and write numbers with the digits 0-9.")


# {grain_*} parameters come from GRAINS below. The Explore page is in English, so its labels are named in English.
TEXTS = {
    "en": {
        "total": "Total {metric}",
        "change_up": "{label} up {pct}%",
        "change_down": "{label} down {pct}%",
        "change_body": "{current}: {value} vs {before} in {previous}.",
        "driver": "Biggest mover: {dimension} = {value}",
        "driver_body": "Changed by {delta}.",
        "driver_body_share": "Changed by {delta}, {share}% of the total change.",
        "forecast": "Next {grain} forecast: {value}",
        "forecast_body": "Likely between {lower} and {upper} ({period}).",
        "unusual": "Unusual {grain}: {period}",
        "unusual_above": "{label} was {value}, {pct}% above the usual ~{expected} around then.",
        "unusual_below": "{label} was {value}, {pct}% below the usual ~{expected} around then.",
        "unusual_above_zero": "{label} was {value}, above the usual ~{expected} around then.",
        "unusual_below_zero": "{label} was {value}, below the usual ~{expected} around then.",
        "unusual_one_more": " 1 other unusual {grain} stands out too (pick the {grain} grain in Explore to see them).",
        "unusual_more": " {n} other unusual {grain}s stand out too (pick the {grain} grain in Explore to see them).",
        "segment": "{value} leads {dimension}",
        "segment_body": "{pct}% of total {metric} ({value}).",
        "quality": "Data quality",
        "outliers": "{n} unusual values ({pct}% of rows) in '{column}' fall far outside the typical range.",
        "missing": "'{column}' is missing in {pct}% of rows.",
        "ask_rows_per": "How many rows are there per {dimension}?",
        "ask_overview": "Give me an overview of this dataset",
        "ask_monthly": "How has total {metric} changed month over month?",
        "ask_highest": "Which {dimension} has the highest {metric}?",
        "ask_compare": "Compare average {metric} by {dimension}",
        "ask_forecast": "Forecast {metric} for the next 3 months",
        "ask_top": "What are the top 10 rows by {metric}?",
        "ask_why": "Why did {label} change last {grain}?",
        "ask_series": "Show {label} by {grain}",
        "clarify": "I'm not sure what you mean by \"{question}\". What would you like to know about this data? For example:",
        "not_understood": "Sorry, I couldn't work that one out. Try rephrasing the question.",
        "ask_me": "Ask me anything about this dataset.",
        "no_dates": "This dataset has no date column, so I can't build a time-series forecast.",
        "no_forecast": "I couldn't build that forecast: {reason}",
        "no_query": "I couldn't build a working query for that question. Try rephrasing it or name the columns you're interested in.",
        "row_count": "The query returned {n} rows.",
    },
    "hi": {
        "total": "कुल {metric}",
        "change_up": "{label}: {pct}% की बढ़त",
        "change_down": "{label}: {pct}% की गिरावट",
        "change_body": "{current}: {value}, जबकि {previous} में {before}।",
        "driver": "सबसे बड़ा बदलाव: {dimension} = {value}",
        "driver_body": "{delta} का बदलाव।",
        "driver_body_share": "{delta} का बदलाव, जो कुल बदलाव का {share}% है।",
        "forecast": "{grain_next} का पूर्वानुमान: {value}",
        "forecast_body": "संभावित दायरा: {lower} से {upper} ({period})।",
        "unusual": "असामान्य {grain_name}: {period}",
        "unusual_above": "{label}: {value}, जो उस समय के सामान्य स्तर (~{expected}) से {pct}% ज़्यादा है।",
        "unusual_below": "{label}: {value}, जो उस समय के सामान्य स्तर (~{expected}) से {pct}% कम है।",
        "unusual_above_zero": "{label}: {value}, जो उस समय के सामान्य स्तर (~{expected}) से ज़्यादा है।",
        "unusual_below_zero": "{label}: {value}, जो उस समय के सामान्य स्तर (~{expected}) से कम है।",
        "unusual_one_more": " ऐसे असामान्य समय और भी हैं: 1 (देखने के लिए Explore में Time grain को {grain_label} पर रखें)।",
        "unusual_more": " ऐसे असामान्य समय और भी हैं: {n} (देखने के लिए Explore में Time grain को {grain_label} पर रखें)।",
        "segment": "{dimension} में {value} सबसे आगे",
        "segment_body": "कुल {metric} का {pct}% ({value})।",
        "quality": "डेटा की गुणवत्ता",
        "outliers": "'{column}' में {n} असामान्य मान ({pct}% पंक्तियाँ) सामान्य दायरे से बहुत बाहर हैं।",
        "missing": "{pct}% पंक्तियों में '{column}' का मान नहीं है।",
        "ask_rows_per": "हर {dimension} में कितनी पंक्तियाँ हैं?",
        "ask_overview": "इस डेटा का संक्षिप्त परिचय दें",
        "ask_monthly": "कुल {metric} महीने-दर-महीने कैसे बदला है?",
        "ask_highest": "किस {dimension} में {metric} सबसे ज़्यादा है?",
        "ask_compare": "{dimension} के अनुसार औसत {metric} की तुलना करें",
        "ask_forecast": "अगले 3 महीनों के लिए {metric} का पूर्वानुमान दें",
        "ask_top": "{metric} के हिसाब से शीर्ष 10 पंक्तियाँ कौन सी हैं?",
        "ask_why": "{grain_last} {label} में बदलाव क्यों आया?",
        "ask_series": "{label} को {grain_by} दिखाएँ",
        "clarify": "\"{question}\" से आपका क्या मतलब है, यह मैं समझ नहीं पाया। आप इस डेटा के बारे में क्या जानना चाहेंगे? जैसे:",
        "not_understood": "माफ़ कीजिए, यह सवाल समझ में नहीं आया। कृपया इसे दूसरे शब्दों में पूछें।",
        "ask_me": "इस डेटा के बारे में कुछ भी पूछें।",
        "no_dates": "इस डेटा में तारीख वाला कोई कॉलम नहीं है, इसलिए पूर्वानुमान नहीं बनाया जा सकता।",
        "no_forecast": "यह पूर्वानुमान नहीं बन सका: {reason}",
        "no_query": "इस सवाल के लिए सही क्वेरी नहीं बन सकी। इसे दूसरे शब्दों में पूछें या कॉलम के नाम बताएँ।",
        "row_count": "क्वेरी से {n} पंक्तियाँ मिलीं।",
    },
    "ta": {
        "total": "மொத்த {metric}",
        "change_up": "{label}: {pct}% உயர்வு",
        "change_down": "{label}: {pct}% சரிவு",
        "change_body": "{current}: {value}; {previous}: {before}.",
        "driver": "மிகப்பெரிய மாற்றம்: {dimension} = {value}",
        "driver_body": "மாற்றம்: {delta}.",
        "driver_body_share": "மாற்றம்: {delta}, மொத்த மாற்றத்தில் {share}%.",
        "forecast": "{grain_next} முன்கணிப்பு: {value}",
        "forecast_body": "{lower} முதல் {upper} வரை இருக்க வாய்ப்புள்ளது ({period}).",
        "unusual": "வழக்கத்திற்கு மாறான {grain_name}: {period}",
        "unusual_above": "{label}: {value}. இது அந்தக் காலத்தின் வழக்கமான அளவை (~{expected}) விட {pct}% அதிகம்.",
        "unusual_below": "{label}: {value}. இது அந்தக் காலத்தின் வழக்கமான அளவை (~{expected}) விட {pct}% குறைவு.",
        "unusual_above_zero": "{label}: {value}. இது அந்தக் காலத்தின் வழக்கமான அளவை (~{expected}) விட அதிகம்.",
        "unusual_below_zero": "{label}: {value}. இது அந்தக் காலத்தின் வழக்கமான அளவை (~{expected}) விட குறைவு.",
        "unusual_one_more": " இதுபோன்ற மற்ற காலங்கள்: 1 (பார்க்க, Explore பக்கத்தில் Time grain-ஐ {grain_label} என மாற்றவும்).",
        "unusual_more": " இதுபோன்ற மற்ற காலங்கள்: {n} (பார்க்க, Explore பக்கத்தில் Time grain-ஐ {grain_label} என மாற்றவும்).",
        "segment": "{dimension}: {value} முன்னிலை",
        "segment_body": "மொத்த {metric} அளவில் {pct}% ({value}).",
        "quality": "தரவின் தரம்",
        "outliers": "'{column}' நெடுவரிசையில் {n} அசாதாரண மதிப்புகள் ({pct}% வரிசைகள்) வழக்கமான வரம்பிற்கு வெகு வெளியே உள்ளன.",
        "missing": "{pct}% வரிசைகளில் '{column}' மதிப்பு இல்லை.",
        "ask_rows_per": "ஒவ்வொரு {dimension} வாரியாக எத்தனை வரிசைகள் உள்ளன?",
        "ask_overview": "இந்தத் தரவைப் பற்றி ஒரு சுருக்கம் தரவும்",
        "ask_monthly": "மொத்த {metric} மாதந்தோறும் எப்படி மாறியுள்ளது?",
        "ask_highest": "எந்த {dimension} அதிக {metric} கொண்டுள்ளது?",
        "ask_compare": "{dimension} வாரியாக சராசரி {metric} அளவை ஒப்பிடவும்",
        "ask_forecast": "அடுத்த 3 மாதங்களுக்கு {metric} முன்கணிப்பு தரவும்",
        "ask_top": "{metric} அடிப்படையில் முதல் 10 வரிசைகள் எவை?",
        "ask_why": "{grain_last} {label} ஏன் மாறியது?",
        "ask_series": "{label} அளவை {grain_by} காட்டவும்",
        "clarify": "\"{question}\" என்பதன் பொருள் எனக்குப் புரியவில்லை. இந்தத் தரவைப் பற்றி என்ன தெரிந்துகொள்ள விரும்புகிறீர்கள்? எடுத்துக்காட்டாக:",
        "not_understood": "மன்னிக்கவும், இந்தக் கேள்வி புரியவில்லை. வேறு விதமாகக் கேட்டுப் பாருங்கள்.",
        "ask_me": "இந்தத் தரவைப் பற்றி எதை வேண்டுமானாலும் கேளுங்கள்.",
        "no_dates": "இந்தத் தரவில் தேதி நெடுவரிசை இல்லை, அதனால் முன்கணிப்பு செய்ய முடியாது.",
        "no_forecast": "இந்த முன்கணிப்பைச் செய்ய முடியவில்லை: {reason}",
        "no_query": "இந்தக் கேள்விக்குச் சரியான வினவலை உருவாக்க முடியவில்லை. வேறு விதமாகக் கேளுங்கள் அல்லது நெடுவரிசைகளின் பெயர்களைக் குறிப்பிடுங்கள்.",
        "row_count": "வினவல் {n} வரிசைகளைத் தந்தது.",
    },
}

# Forms of each time grain that the sentences above need
GRAINS = {
    "hi": {
        "day": {"name": "दिन", "next": "अगले दिन", "last": "पिछले दिन", "by": "दिन के अनुसार"},
        "week": {"name": "सप्ताह", "next": "अगले सप्ताह", "last": "पिछले सप्ताह", "by": "सप्ताह के अनुसार"},
        "month": {"name": "महीना", "next": "अगले महीने", "last": "पिछले महीने", "by": "महीने के अनुसार"},
        "quarter": {"name": "तिमाही", "next": "अगली तिमाही", "last": "पिछली तिमाही", "by": "तिमाही के अनुसार"},
        "year": {"name": "साल", "next": "अगले साल", "last": "पिछले साल", "by": "साल के अनुसार"},
    },
    "ta": {
        "day": {"name": "நாள்", "next": "அடுத்த நாளுக்கான", "last": "கடந்த நாளில்", "by": "நாள் வாரியாக"},
        "week": {"name": "வாரம்", "next": "அடுத்த வாரத்திற்கான", "last": "கடந்த வாரத்தில்", "by": "வாரம் வாரியாக"},
        "month": {"name": "மாதம்", "next": "அடுத்த மாதத்திற்கான", "last": "கடந்த மாதத்தில்", "by": "மாதம் வாரியாக"},
        "quarter": {"name": "காலாண்டு", "next": "அடுத்த காலாண்டிற்கான", "last": "கடந்த காலாண்டில்", "by": "காலாண்டு வாரியாக"},
        "year": {"name": "ஆண்டு", "next": "அடுத்த ஆண்டிற்கான", "last": "கடந்த ஆண்டில்", "by": "ஆண்டு வாரியாக"},
    },
}


def say(lang: str, key: str, **params) -> str:
    """One of the fixed sentences in the chosen language."""
    grain = params.get("grain")
    if grain:
        params["grain_label"] = grain.capitalize()
        params.update({f"grain_{form}": text for form, text in GRAINS.get(lang, {}).get(grain, {}).items()})
    return TEXTS[lang][key].format(**params)


def quality_note(lang: str, kind: str, column: str, n: int, rows: int) -> str:
    """Data quality note for a column with many unusual ("outliers") or missing ("missing") values."""
    pct = 100 * n / rows if rows else 0
    return say(lang, kind, column=column, n=n, pct=f"{pct:.1f}" if kind == "outliers" else f"{pct:.0f}")
