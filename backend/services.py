from google import genai
from google.genai import types
import os
from schemas import PriceEvaluationResponse

# Initialize Gemini Client
client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))

async def evaluate_job_price_with_gemini(
    service_name: str, 
    description: str, 
    worker_quoted_price: float, 
    image_bytes: bytes = None
):
    system_instruction = (
        "You are an expert pricing mediator for a home-services marketplace in India. "
        "Your job is to evaluate if a service worker's on-site quoted price is fair to the customer, "
        "accounting for local labor costs, complexity, and materials. "
        "Return a fair market range. If the worker's quote is within or below this range, mark it as fair (True). "
        "If it is significantly higher, mark it as unfair (False). "
        "The reasoning MUST be highly polite, acting as a neutral mediator, explaining the standard market range so the customer and worker can negotiate peacefully."
    )

    prompt_content = [
        f"Service Category: {service_name}",
        f"Task Description/Notes: {description}",
        f"Worker's On-Site Quoted Price: ₹{worker_quoted_price}",
        "Analyze this task, evaluate if the worker's price is fair to the customer, and output the required JSON."
    ]

    if image_bytes:
        prompt_content.append(
            types.Part.from_bytes(data=image_bytes, mime_type="image/jpeg")
        )

    # Model updated to gemini-2.5-flash
    response = client.models.generate_content(
        model="gemini-2.5-flash", 
        contents=prompt_content,
        config=types.GenerateContentConfig(
            system_instruction=system_instruction,
            response_mime_type="application/json",
            response_schema=PriceEvaluationResponse,
            temperature=0.2, 
        ),
    )

    return response.parsed