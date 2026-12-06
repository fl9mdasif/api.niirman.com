// Shared API contract: update the corresponding web repository schema when this shape changes.
/** Bangladesh National Herbarium's published 64-district map/list, normalized to stable IDs.
 * Source: https://objectstorage.ap-dcc-gazipur-1.oraclecloud15.com/n/axvjbnqprylg/b/V2Ministry/o/office-bnh/2024/12/0fc1c21f91964740b23cb6fff5eb7e84.pdf#page=4
 */
export const calculatorDistricts = [
  ["BAGERHAT", "Bagerhat", "বাগেরহাট"], ["BANDARBAN", "Bandarban", "বান্দরবান"], ["BARGUNA", "Barguna", "বরগুনা"], ["BARISHAL", "Barishal", "বরিশাল"],
  ["BHOLA", "Bhola", "ভোলা"], ["BOGURA", "Bogura", "বগুড়া"], ["BRAHMANBARIA", "Brahmanbaria", "ব্রাহ্মণবাড়িয়া"], ["CHANDPUR", "Chandpur", "চাঁদপুর"],
  ["CHATTOGRAM", "Chattogram", "চট্টগ্রাম"], ["CHUADANGA", "Chuadanga", "চুয়াডাঙ্গা"], ["CUMILLA", "Cumilla", "কুমিল্লা"], ["COXS_BAZAR", "Cox's Bazar", "কক্সবাজার"],
  ["DHAKA", "Dhaka", "ঢাকা"], ["DINAJPUR", "Dinajpur", "দিনাজপুর"], ["FARIDPUR", "Faridpur", "ফরিদপুর"], ["FENI", "Feni", "ফেনী"],
  ["GAIBANDHA", "Gaibandha", "গাইবান্ধা"], ["GAZIPUR", "Gazipur", "গাজীপুর"], ["GOPALGANJ", "Gopalganj", "গোপালগঞ্জ"], ["HABIGANJ", "Habiganj", "হবিগঞ্জ"],
  ["JAIPURHAT", "Jaipurhat", "জয়পুরহাট"], ["JAMALPUR", "Jamalpur", "জামালপুর"], ["JASHORE", "Jashore", "যশোর"], ["JHALAKATI", "Jhalakati", "ঝালকাঠি"],
  ["JHENAIDAHA", "Jhenaidaha", "ঝিনাইদহ"], ["KHAGRACHHARI", "Khagrachhari", "খাগড়াছড়ি"], ["KHULNA", "Khulna", "খুলনা"], ["KISHOREGANJ", "Kishoreganj", "কিশোরগঞ্জ"],
  ["KURIGRAM", "Kurigram", "কুড়িগ্রাম"], ["KUSHTIA", "Kushtia", "কুষ্টিয়া"], ["LAKSHMIPUR", "Lakshmipur", "লক্ষ্মীপুর"], ["LALMONIRHAT", "Lalmonirhat", "লালমনিরহাট"],
  ["MADARIPUR", "Madaripur", "মাদারীপুর"], ["MAGURA", "Magura", "মাগুরা"], ["MANIKGANJ", "Manikganj", "মানিকগঞ্জ"], ["MEHERPUR", "Meherpur", "মেহেরপুর"],
  ["MOULVIBAZAR", "Maulvi Bazar", "মৌলভীবাজার"], ["MUNSHIGANJ", "Munshiganj", "মুন্সীগঞ্জ"], ["MYMENSINGH", "Mymensingh", "ময়মনসিংহ"], ["NAOGAON", "Naogaon", "নওগাঁ"],
  ["NARAIL", "Narail", "নড়াইল"], ["NARAYANGANJ", "Narayanganj", "নারায়ণগঞ্জ"], ["NARSINGDI", "Narsingdi", "নরসিংদী"], ["NATORE", "Natore", "নাটোর"],
  ["NAWABGANJ", "Nawabganj", "নবাবগঞ্জ"], ["NETRAKONA", "Netrakona", "নেত্রকোনা"], ["NILPHAMARI", "Nilphamari", "নীলফামারী"], ["NOAKHALI", "Noakhali", "নোয়াখালী"],
  ["PABNA", "Pabna", "পাবনা"], ["PANCHAGARH", "Panchagarh", "পঞ্চগড়"], ["PATUAKHALI", "Patuakhali", "পটুয়াখালী"], ["PIROJPUR", "Pirojpur", "পিরোজপুর"],
  ["RAJBARI", "Rajbari", "রাজবাড়ী"], ["RAJSHAHI", "Rajshahi", "রাজশাহী"], ["RANGAMATI", "Rangamati", "রাঙামাটি"], ["RANGPUR", "Rangpur", "রংপুর"],
  ["SATKHIRA", "Satkhira", "সাতক্ষীরা"], ["SHARIATPUR", "Shariatpur", "শরীয়তপুর"], ["SHERPUR", "Sherpur", "শেরপুর"], ["SIRAJGANJ", "Sirajganj", "সিরাজগঞ্জ"],
  ["SUNAMGANJ", "Sunamganj", "সুনামগঞ্জ"], ["SYLHET", "Sylhet", "সিলেট"], ["TANGAIL", "Tangail", "টাঙ্গাইল"], ["THAKURGAON", "Thakurgaon", "ঠাকুরগাঁও"],
] as const;

export const calculatorDistrictCodes = calculatorDistricts.map(([code]) => code) as [string, ...string[]];
