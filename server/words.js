// Word packs. Add words here, comma separated. Keep them drawable.
const list = (s) => s.split(',').map((w) => w.trim()).filter(Boolean);

const everyday = list(`
umbrella, bicycle, ladder, candle, pillow, scissors, backpack, toothbrush, glasses, camera, guitar, piano, drum, trumpet,
rocket, airplane, helicopter, submarine, sailboat, train, tractor, ambulance, fire truck, skateboard, hot air balloon,
castle, lighthouse, bridge, windmill, igloo, tent, treehouse, pyramid, skyscraper, fountain, playground, swing, slide,
mountain, volcano, island, waterfall, desert, forest, beach, river, rainbow, lightning, tornado, snowflake, cloud, moon, star,
sun, planet, telescope, robot, alien, ghost, wizard, pirate, ninja, astronaut, mermaid, vampire, clown, king, queen, knight,
crown, sword, shield, treasure, map, compass, anchor, key, lock, door, window, chimney, fence, mailbox, bench, street light,
traffic light, stop sign, wheel, engine, battery, light bulb, lamp, fan, fridge, oven, toaster, kettle, teapot, mug, bottle,
fork, spoon, knife, plate, bucket, broom, mop, sponge, soap, towel, bathtub, shower, toilet, mirror, comb, hair dryer,
lipstick, perfume, ring, necklace, earring, watch, clock, alarm clock, hourglass, calendar, newspaper, book, pencil, eraser,
ruler, paintbrush, crayon, envelope, stamp, gift, balloon, birthday cake, firework, kite, yo-yo, teddy bear, doll, puzzle,
dice, chess, playing cards, video game, headphones, microphone, television, laptop, keyboard, mouse, printer, phone, magnet,
hammer, screwdriver, saw, nail, wrench, shovel, axe, rope, chain, hook, fishing rod, football, basketball, tennis racket,
baseball bat, bowling, golf, dartboard, trophy, medal, whistle, helmet, boxing glove, surfboard, snowman, sled, ice skates,
sock, shoe, boot, hat, scarf, glove, jacket, dress, tie, belt, button, zipper, pocket, wallet, coin, piggy bank, suitcase,
passport, parachute, bandage, syringe, stethoscope, tooth, skeleton, brain, heart, eye, ear, nose, mouth, tongue, finger,
foot, muscle, beard, mustache, ponytail, shadow, footprint, campfire, matchstick, bomb, cactus, sunflower, rose, tulip, leaf,
acorn, mushroom, bird nest, spider web, beehive, bone, feather, scarecrow, well, cave, tunnel, escalator, elevator, stairs,
roller coaster, ferris wheel, circus, zoo, museum, library, hospital, school, bakery, gas station, parking, map, garden,
sleeping, dancing, swimming, singing, crying, sneezing, juggling, fishing, camping, cooking, selfie, sandcastle, magic trick
`);

const animals = list(`
elephant, giraffe, kangaroo, penguin, octopus, dolphin, shark, whale, jellyfish, starfish, seahorse, crab, lobster, shrimp,
turtle, snail, frog, crocodile, snake, lizard, chameleon, dinosaur, dragon, unicorn, horse, zebra, donkey, cow, pig, sheep,
goat, chicken, rooster, duck, goose, swan, turkey, peacock, flamingo, parrot, owl, eagle, pigeon, crow, woodpecker, ostrich,
bat, bee, butterfly, caterpillar, ladybug, ant, spider, scorpion, mosquito, dragonfly, worm, cat, dog, puppy, hamster, rabbit,
mouse, squirrel, hedgehog, skunk, raccoon, beaver, fox, wolf, bear, panda, koala, sloth, monkey, gorilla, lion, tiger,
leopard, cheetah, rhinoceros, hippopotamus, camel, llama, deer, moose, buffalo, seal, walrus, polar bear, otter, goldfish,
pufferfish, swordfish, stingray, platypus, armadillo, anteater, porcupine, mammoth, tadpole, firefly, grasshopper
`);

const food = list(`
pizza, burger, hot dog, sandwich, taco, burrito, sushi, noodles, spaghetti, lasagna, pancake, waffle, donut, cupcake, cookie,
croissant, bread, bagel, pretzel, popcorn, french fries, cheese, butter, egg, omelette, bacon, sausage, steak, meatball,
salad, soup, rice, dumpling, ice cream, milkshake, chocolate, lollipop, cotton candy, candy cane, marshmallow, jelly, honey,
jam, pie, cheesecake, apple, banana, orange, lemon, lime, grapes, strawberry, blueberry, cherry, watermelon, pineapple, mango,
papaya, coconut, kiwi, peach, pear, pomegranate, avocado, tomato, potato, carrot, corn, broccoli, cauliflower, cabbage,
onion, garlic, ginger, chili pepper, cucumber, pumpkin, eggplant, peas, spinach, peanut, almond, cashew, coffee, tea,
lemonade, water bottle, smoothie, ketchup, salt, chef, chopsticks, frying pan, rolling pin, blender, lunch box, picnic,
gingerbread man, fortune cookie, ice cube, pickle, olive, radish, beetroot, mushroom soup, garlic bread, corn on the cob
`);

const india = list(`
taj mahal, auto rickshaw, cricket, cricket bat, stumps, samosa, jalebi, dosa, idli, vada pav, pani puri, biryani, naan, roti,
paneer, gulab jamun, laddu, kulfi, lassi, chai, mango pickle, papad, thali, tiffin, pressure cooker, belan, mehndi, bindi,
bangles, saree, turban, kurta, sherwani, dhoti, dupatta, jhumka, diya, rangoli, diwali, holi, pichkari, kite, dandiya, garba,
bhangra, kathak, tabla, sitar, flute, dhol, harmonium, peacock, tiger, elephant, cow, lotus, banyan tree, coconut tree, sugarcane,
rupee, red fort, india gate, gateway of india, qutub minar, charminar, golden temple, lotus temple, houseboat, himalayas,
ganges, monsoon, umbrella, traffic jam, local train, scooter, truck, bullock cart, camel, rajasthan, kerala, tea garden,
yoga, namaste, wedding, baraat, groom on horse, garland, temple, bell, conch, trident, rakhi, matka, charpai, hand pump,
snake charmer, carrom, kabaddi, kho kho, gilli danda, marbles, ludo, chess, bollywood, film camera, popcorn, street dog, monkey
`);

const uniq = (a) => [...new Set(a)];
export const PACKS = {
  mix: uniq([...everyday, ...animals, ...food]),
  animals: uniq(animals),
  food: uniq(food),
  india: uniq(india),
};
