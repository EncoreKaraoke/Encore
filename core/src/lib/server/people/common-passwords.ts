// The 1,000 most common passwords of 8 or more characters (shorter ones already fail the length rule), in order,
// from SecLists' Passwords/Common-Credentials/Pwdb_top-10000.txt (MIT; see CREDITS.md). Server only, about 9.8 KB.
// Compared lower-cased. See docs/SERVER.md#saved-accounts.
const LIST = `
123456789 password 12345678 1234567890 1q2w3e4r5t q1w2e3r4t5y6 iloveyou 1q2w3e4r qwertyuiop yuantuo2012
qwerty123 1qaz2wsx3edc password1 1qaz2wsx princess 987654321 q1w2e3r4 123123123 asdfghjkl football 1234qwer
superman sunshine N0=Acc3ss abcd1234 computer baseball 0123456789 qwer1234 liverpool michelle 11111111 starwars
123456789a q1w2e3r4t5 147258369 Password qazwsxedc jennifer asdf1234 789456123 aa123456 qweasdzxc internet
minecraft super123 trustno1 88888888 chocolate D1lakiss pakistan alexander 12341234 samantha 1234567891
blink182 1qazxsw2 babygirl whatever 12qwaszx zaq12wsx butterfly passw0rd jonathan 0987654321 changeme 123qweasd
asdfasdf basketball benjamin Password1 spiderman a123456789 123654789 12345678910 qwertyui christian anhyeuem
nks230kjs82 rr123456rr metallica 00000000 123hfjdk147 mercedes 123456abc password123 147852369 hello123
qwerty12 slipknot 741852963 qwerty12345 victoria 12344321 cocacola 1111111111 12345qwert jordan23 11223344
asdasdasd elizabeth michael1 nicholas 1q2w3e4r5t6y barcelona pokemon1 iloveyou1 87654321 liverpool1
123qweasdzxc danielle Indya123 a1b2c3d4 startfinding friendster <password> darkness qazwsx123 charlie1 asdfghjk
november juventus lizottes 1234abcd december spongebob princess1 scorpion sebastian nintendo midnight passwort
azertyuiop Groupd2013 patricia warcraft comeon11 creative elephant football1 R9lw4j8khX caroline 123qwe123
inuyasha maverick alexandra garfield 123456aa lovelove september logitech hallo123 aaaaaaaa twilight myspace1
beautiful stephanie asdasd123 swordfish tinkerbell 2012comeer 0000000000 charlotte 999999999 hellokitty
1a2b3c4d abc123456 qwert123 hardcore manchester marseille welcome1 marlboro poohbear fuckyou1 1234554321
icecream 12121212 veronica kimberly 123456789q precious lollipop carolina india123 christine jessica1 greenday
portugal 9876543210 qq123456 leonardo PASSWORD superman1 1234567a Abcd1234 cristina bismillah 4815162342
a1234567 steelers asd123456 runescape matthew1 qwerty123456 simpsons 963852741 isabella sterling arsenal1
anthony1 chelsea1 mahalkita softball snickers catherine rockstar 12345qwerty snowball corvette motorola
12345678a 1029384756 fernando abc12345 remember emmanuel brittany blahblah qwerty1234 shopping isabelle
youbye123 superstar computer1 cambiami 123698745 kawasaki 6V21wbgad 1122334455 courtney aobo2010 21212121
qqww1122 password12 valentina fuckyou2 brooklyn qwerasdf scarface pa55word william1 1123581321 demon1q2w3e
angelina williams christopher iloveyou2 undertaker linkinpark drowssap angelica demon1q2w3e4r sunshine1
bullshit 1464688081 asdqwe123 nonmember baseball1 a1s2d3f4 dolphins paradise demon1q2w3e4r5t lincogo1 159753qq
chouchou zxcvbnm123 password2 ihateyou qwert12345 stargate microsoft christina dragonball gangster killer123
147896325 alejandro santiago qweasd123 Passw0rd kristina strawberry sunflower bigdaddy Blink123 assassin
Telechargement 1234512345 champion brandon1 abcdefgh mamapapa starwars1 harrypotter samsung1 westside a12345678
kingkong facebook motdepasse bearshare asdf12345 loverboy alexandre megaparol12345 pokemon123 maryjane ragnarok
savannah anderson jasmine1 california australia valentin realmadrid zxcvbnm1 justinbieber admin123 baili123com
wow12345 rush2112 einstein startrek qwerty321 golfcourse security pk3x7w9W 1qa2ws3ed freedom1 nyq28Giz1Z
cheyenne florence test1234 chicken1 oblivion crossfire bestfriend pass1234 g13916055158 110110jp rammstein
321654987 r9uKWcfx teddybear chocolat 123456123 terminator lpz93sssKqw8Q wolverine 25251325 platinum u1v7hHh7eF
serenity kathleen panasonic sweetpea 22222222 7uGd5HIp2J letmein1 cutiepie starcraft ronaldo7 sweetheart
satan666 michelle1 123321123 Megaparol12345 chocolate1 goodluck scotland godzilla qweqweqwe patrick1 virginia
123456asd 1qaz1qaz s219arfsPK zaq1xsw2 giovanni predator ka_dJKHJsy6 handsome freeze112 engineer asshole1
babygirl1 francisco OcPOOok325 123456qwerty marshall 123454321 55555555 qwe123qwe lasvegas passport Parola12
christmas apple123 Jundian2011xr nathalie darkangel skittles jamesbond infinity colorado alexander1 monster1
richard1 nightmare goldfish children thegreat123 poiuytrewq warhammer hollywood testtest galatasaray spitfire
idontknow muhammad 12345671 111222333 qweasdzxc123 diamond1 wordpass mustang1 happy123 cooldude mitchell
alessandro rangers1 shithead Aa123456 123789456 dragon123 valentine madison1 zxcv1234 azerty123 cristian
something c43qpul5RZ angel123 W5tn36alfW megasecret onepiece gabriela francesca happiness 12301230 lawrence
kittycat hercules diamonds alladin79 blablabla huhbbhzu78 9uzp9jEk3F firebird daniel123 franklin adgjmptw
jennifer1 77777777 johncena qazwsx12 password01 webhompass 7894561230 192837465 naruto123 k47Rizxt2G 14789632
register 12369874 123456qwe 31415926 francesco moonlight 6hBf28W791 123456987 bwFq23jp7F samantha1 harrison
playstation margaret fireball YfDbUfNjH10305070 mountain pineapple volleyball qazxswedc lol12345 napoleon
111111111 1234asdf ciaociao swimming 5xfgs3Ii9D warcraft3 katherine babydoll welcome123 butthead Id6c3wr6uN
business master123 redskins peterpan jackson1 Megaparol godisgood beatrice penelope yankees1 heather1 slipknot1
vladimir cameron1 indonesia 135792468 scoobydoo 3s43pth5aea blessing lucas123 123456qq thuglife buttercup
sapphire lollypop qweqwe123 monkey123 aaaaaaaaaa maiyeuem 123456123456 123456789z 168ASD168 bulldogs enterprise
schalke04 birthday 6Qd7Sa2B qwerqwer cassandra 99999999 11235813 carpediem zxasqw12 14531453 blessed1 25802580
drpepper pa55w0rd skywalker estrella contraseña thunder1 lorraine morning21 dragon12 5555555555 aquarius
mohammed forever1 qazwsxedc123 killer12 panthers blizzard 123456654321 research univers2l guinness giuseppe
bubbles1 download handball qazwsxedcrfv a123456a sporting veronika eternity agent007 pavilion qawsedrf fussball
Qwerty123 spartan117 1q2w3e4r5 lacrosse thailand friendship argentina wildcats aspirine federico pussycat
Thegreat123 martinez 369258147 qwerty11 amsterdam scooter1 hellfire bollocks james123 iw14Fi9jxL melissa1
doraemon ukflbfnjh12 maradona metallica1 123456781 finalfantasy truelove 12345678901 mypassword ncc1701d
home0401 1234567q explorer callofduty qwe123456 spiderman1 wangyut2 xiang123456 VQsaBLPzLa interests redwings
butterfly1 westlife michigan stratfor america1 elizabeth1 kamikaze colombia arschloch a1b2c3d4e5 david123
69696969 987456321 samon123 anastasia deathnote friends1 dd123456 AKAX89Wn ab123456 ilikepie 123456789123
formula1 capricorn find_pass qwerqwer2 fenerbahce ILOVEYOU raiderz1 anything mariposa 19871987 Minecraft
d71lWz9zjS jesuschrist India123 dominique a5978161 rebecca1 jesus123 karolina 10203040 tiger123 newcastle
chester1 babyblue whatever1 john!20130605at1753 senha123 pass1478 92k2cizCdP qqqqqqqq ultimate projectsadminx
hongkong wrestling 1a2s3d4f lightning paintball loveless makaveli papillon ji394su3 pok29q6666 jeremiah
internet1 princesa geronimo love1234 tottenham atlantis 1zyYbyt82A 123qwerty dickhead X99QOmx561 rainbow1
salvador christian1 asdfghjkl1 su123456 19841984 akatsuki february gamecube cherokee bluebird 19851985
skateboard 19951995 lighthouse fK3456abc sandrine warcraft1 12345679 stardust 123456789m kristine i84Avh9ltI
shannon1 american xxxxxxxx benjamin1 3ffU7awp6Z svetlana 9-11-1961 ronaldinho playboy1 woaini1314 19891989
sexygirl spongebob1 margarita 19861986 dragonballz babylove defender 1234567899 Welcome123 dt123456 3odi15ngxb
monkey12 nicholas1 12131415 gabrielle gabriel1 1password blackcat josephine 1234567890q watermelon ilovejesus
google123 kevin123 hgrFQg4577 sephiroth evangelion azsxdcfv ms0083jxj sherlock fuckoff1 1234567890a ViPHV5J736
motherfucker P@ssw0rd monalisa justdoit jonathan1 evolution awesome1 ilovegod chris123 destiny1 money123
10101010 asd123asd 19941994 3sYqo15hiL alexandru 19961996 personal catalina cleopatra shadow12 southpark
hahahaha blackjack alejandra aaa123123 paramore andromeda deftones iverson3 rosemary shamrock bluemoon
love4ever incorrect pokemon12 as123456 chandler fyfcnfcbz 134679852 13131313 warriors papamama Welcome1
1q2w3e4r5t6y7u newyork1 marianne 19821982 soccer12 bionicle johnjohn opensesame sebastien 123456as bubblegum
power123 19921992 werewolf cowboys1 darkside 12345678q lionking michaela 11112222 robinson r2d2c3po scarlett
istanbul snowflake iw14Fi9jwQa abcde12345 password11 qwertyuiop1 babygurl taishan2011 fktrcfylh Hevhk43n9J
dragonfly applepie raiders1 hamilton immortal starfish valencia kissmyass Tester01 123456789s 123mudar
shadow123 billybob aaaa1111 lakers24 p4ssw0rd lovelife ladygaga hotstuff newcastle1 falighthouse jellybean
minecraft123 devil666 19971997 nuttertools q123456789 18n28n24a5 abcdef123 naruto12 billabong telephone
frederic qaz123456 halflife asd12345 juliette l6ho3tg7WB renegade 123qwe123qwe cinderella motherlode dingdong
everton1 BBLeo1zz ironmaiden 19801980 greenday1 66666666 blueberry 19981998 lollollol omsairam clifford
komputer battlefield buddy123 patriots universal hellsing lkjhgfdsa 44444444 chrisbrown 33333333 phoenix1
stonecold pingpong playstation3 philippe master12 smackdown 98765432 revolution fernanda redalert Xt97794xT
madeline magnolia singapore Password123 green123 stephane cannabis babylon5 19931993 lincogoA1 01020304
abcdefg1 Hello123 12qw34er mississippi punkrock onedirection dolphin1 princesse fxzZ75yer munchkin windows7
12345678900 qwertyqwerty jackson5 Byusdg23 3qvn5K4qgV lavender 19831983 qwertyuio valentino jordan12 ferrari1
danielle1 nevermind labrador a1a2a3a4 dietcoke zxcasdqwe victoria1 dfg5Fhg5VGFh1 Yaorqw12334 wolfgang charlene
crystal1 snuggles apollo13 laurence keyboard kingston popcorn1 soccer10 godislove mathilde morpheus mrf11277215
lineage2 zachary1 thankyou pornstar snowboard starlight guillaume mama1234 verbatim rolltide
`;

/** Lower-cased: the check compares a lower-cased password. */
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set(
	LIST.trim()
		.split(/\s+/)
		.map((p) => p.toLowerCase())
);
