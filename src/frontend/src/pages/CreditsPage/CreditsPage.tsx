/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { Grid, Typography } from '@mui/material'; // some imports from libraries
import { NERButton } from '../../components/NERButton';
import { useState } from 'react';
import PageBlock from '../../layouts/PageBlock'; // ...and from other files
import PageLayout from '../../components/PageLayout';

const CreditsPage: React.FC = () => {
  // This is the list of names that get displayed, add yours here!
  // each item in the list is a JSON (javascript object notation) object that has the keys
  // 'name' and 'color', and optionally 'sx' if you want to use a special style
  // the type notation tells us that name is a string and color is a string
  // think of JSON like a map with keys and values
  const names: { name: string; color: string; sx?: {} }[] = [
    { name: 'Anthony Bernardi', color: '#566bd4' },
    { name: 'Reid Chandler', color: '#e53774' },
    {
      name: 'Ari Saharay',
      color: 'transparent',
      sx: {
        background:
          'linear-gradient(90deg, rgba(255, 0, 0, 1) 0%, rgba(255, 154, 0, 1) 10%, rgba(208, 222,' +
          ' 33, 1) 20%, rgba(79, 220, 74, 1) 30%, rgba(63, 218, 216, 1) 40%, rgba(47, 201, 226,' +
          ' 1) 50%, rgba(28, 127, 238, 1) 60%, rgba(95, 21, 242, 1) 70%, rgba(186, 12, 248, 1)' +
          ' 80%, rgba(251, 7, 217, 1) 90%, rgba(255, 0, 0, 1) 100%)',
        '-webkit-background-clip': 'text'
      }
    },
    { name: 'Kevin Chen', color: '#00A36C' },
    { name: 'Konstantinos Zeimbekis', color: '#a364b1' },
    { name: 'Ji-min Kim', color: '#7ae0c1' },
    { name: 'Zack Roth', color: '#4a6741', sx: { px: 1, backgroundColor: '#E8D8CC', borderRadius: 2 } },
    { name: 'Megan Liu', color: '#3d609e' },
    { name: 'Peyton McKee', color: '#6a3941' },
    { name: 'Tucker Gwertzman', color: '#25e6e2' },
    { name: 'Donny Le', color: '#03fcf4' },
    { name: 'Ryan Howe', color: '#3cce20' },
    { name: 'Ethan Szeto', color: '#404040' },
    { name: 'Adarsh Jayaram', color: '#ff0000' },
    { name: 'Harish Sundar', color: '#7f00ff' },
    { name: 'Sahil Shah', color: '#288BA8' },
    { name: 'Veda Nandikam', color: '#d3cefc' },
    { name: 'Nezam Jazayeri', color: '#42b3f5' },
    { name: 'Ben Weiss', color: '#8a8f5c' },
    { name: 'Mihir Walvekar', color: '#00A36C' },
    { name: 'Neil Satsangi', color: '#3cce20' },
    { name: 'Gilad Avni-Heller', color: '#d333ff' },
    { name: 'Arnav Rathore', color: '#00FFFF' },
    { name: 'Ethan Moskowitz', color: '#1434A4' },
    { name: 'Roger Huang', color: '#0000ff' },
    { name: 'Hamsini Malli', color: '#A020F0' },
    { name: 'Mokkh Mitsuntisuk', color: '#d4af37' },
    { name: 'Gilad Avni-Heller', color: '#d333ff' },
    { name: 'Edward Ibarra', color: '#c4a484' },
    { name: 'Sean Walker', color: '#fa8072' },
    { name: 'Anastasia Sobolina', color: '#C9A9A6' },
    { name: 'Nick Tarallo', color: '#1d4ee1' },
    { name: 'Ray Kong', color: '#87CEEE' },
    { name: 'Andrew Panos', color: '#4ab5f7' },
    { name: 'Jonathan Chen', color: '#e76869' },
    { name: 'Zach Marino', color: '#c175ff' },
    { name: 'Horace Mai', color: '#5c8f70' },
    { name: 'Jared Ritchie', color: '#f0354e' },
    { name: 'Alan Zhan', color: '#7AD0AC' },
    { name: 'Sutton Spindler', color: '#53A3ff' },
    { name: 'Vanessa Fobid', color: '#a30062' },
    { name: 'Emma Vonbuelow', color: '#c77ad0' },
    { name: 'Aidan Roche', color: '#20B1AA' },
    { name: 'Carrie Wang', color: '#f9cfc8' },
    { name: 'Kenneth Wan', color: '#00FFFF' },
    { name: 'Madeline Engle', color: '#FF2D76' },
    { name: 'Parth Kabra', color: '#e53774' },
    { name: 'Riley Platz', color: '#2d2fa6' },
    { name: 'Martin Hema', color: '#9125cc' },
    { name: 'Shree Singhal', color: '#ff7ca4' },
    { name: 'Isaac Levine', color: '#6a3941' },
    { name: 'Pooja Ramakrishnan', color: '#9125cc' },
    { name: 'Andrew Tsai', color: '#3281a8' },
    { name: 'Ahnaf Inkiad', color: '#ab38b5' },
    { name: 'Aaryan Jain', color: '#e53774' },
    { name: 'Jameson Ho', color: '#A020F0' },
    { name: 'Yechan Na', color: '#C2B078' },
    { name: 'Liam Kosar', color: '#eb66ff' },
    { name: 'Daniel Yu', color: '#bdc0c7' },
    { name: 'Jake Wu-Chen', color: '#bdc0c7' },
    { name: 'Matthew Tung', color: '#C0C0C0' },
    { name: 'William Seward', color: '#e53774' },
    { name: 'Quinn Louie', color: '#3281a8' },
    { name: 'Pierre Dang', color: '#31875a' },
    { name: 'Liu von Engelbrechten', color: '#2969f2' },
    {
      name: 'Zach Norman',
      color: 'transparent',
      sx: {
        background: 'linear-gradient(90deg, rgba(255,0,0,1) 0%, rgba(255,0,243,1) 50%, rgba(164,0,255,1) 100%);',
        '-webkit-background-clip': 'text'
      }
    },
    { name: 'Ethan Mouri', color: '#00bbff' },
    { name: 'Laith Taher', color: '#000080' },
    { name: 'Teera Tesharojanasup', color: '#DC143C', sx: { px: 1, backgroundColor: '#E8D8CC', borderRadius: 10 } },
    { name: 'Griffin Cooper', color: '#02d69a' },
    { name: 'Amani Scarborough', color: '#e34db6' },
    { name: 'Peter Moise', color: '#FF0000' },
    { name: 'Srihari Raman', color: '#FF2400' },
    { name: 'Kaiyang Zheng', color: '#FFFF00' },
    { name: 'Waasif Mahmood', color: '#114a13' },
    { name: 'Matthew Wang', color: '#c657f2' },
    { name: 'Sharon Yang', color: '#ed8a5f' },
    { name: 'Jonah Chang', color: '#9AAB89' },
    { name: 'Ha Nguyen', color: '#ff9812' },
    { name: 'Sathvik Charugundla', color: '#00fff2ff' },
    { name: 'Samantha Moy', color: '#d287fa' },
    { name: 'Benjamin Zhu', color: '#ccccff' },
    { name: 'Stephanie Xu', color: '#ffcd42' },
    { name: 'Hareg Aderie', color: '#34b46c' },
    { name: 'Motto Sereeyothin', color: '#000000' },
    { name: 'Raymond Tsai', color: '#66cdaa' },
    { name: 'Arinjay Singh', color: '#7bb5dc' },
    { name: 'Aarav Shyamkumar', color: '#FF0000' },
    { name: 'Raghav Mathur', color: '#009933' },
    { name: 'Anika Sharma', color: '#ff0000' },
    { name: 'William (Jack) Turner', color: '#ff5733' },
    { name: 'Natasha Joshi', color: '#00f7ffff' },
    {
      name: 'Samson Ajayi',
      color: '6a0dad',
      sx: {
        background: 'linear-gradient(90deg, rgba(245,0,0,1) 0%, rgba(255,0,243,1) 50%, rgba(164,0,255,1) 100%);',
        px: 1.5,
        borderRadius: 2.5,
        textShadow: '0 0 2px rgba(0,0,0), 0 0 20px rgba(220,220,220,1)'
      }
    },
    { name: 'Christian Bacalhau', color: '#6a0dad' },
    { name: 'Gurshan Sidhu', color: '#487c90' },
    {
      name: 'Dao Ho',
      color: 'white',
      sx: {
        background: 'linear-gradient(90deg, rgba(255,0,0,1) 0%, rgba(255,0,243,1) 50%, rgba(164,0,255,1) 100%);',
        px: 1.5,
        borderRadius: 3
      }
    },
    {
      name: 'Kaan Tural',
      color: 'transparent',
      sx: {
        background: 'linear-gradient(90deg, rgba(255,0,0,1) 0%, rgba(0,128,255,1) 100%)',
        '-webkit-background-clip': 'text',
        textShadow: '0 0 5px rgba(255,0,0,1), 0 0 10px rgba(0,128,255,1)'
      }
    },
    { name: 'Kevin Polackal', color: '#800080' },
    { name: 'Sindhu Balamurugan', color: '#c170fa' },
    { name: 'Lily Shiomitsu', color: '#008080' },
    { name: 'Kevin Yang', color: '#0000FF' },
    { name: 'Jack Mitchell', color: '808000' },
    { name: 'Zoey Guo', color: '#E34949' },
    { name: 'Qihong Wu', color: '#87CEEB' },
    { name: 'Jessica Zhao', color: '#6495ED' },
    { name: 'Neel Raut', color: '#023665' },
    { name: 'Qihong Wu', color: '#87CEEB' },
    { name: 'Megan Lai', color: '#52B2BF' },
    { name: 'Eric Sun', color: '#FCCAED' },
    { name: 'Yash Jayaprakash', color: '#66b2b2' },
    { name: 'Maggie Chua', color: '#E6E6FA' },
    { name: 'Bradford Derby', color: '#577DD5' },
    { name: 'Makarios Mansour', color: '#DC143C' },
    { name: 'Lauren Phan', color: '#F3A7C0' },
    { name: 'Vidyuth Ramkumar', color: '#800000' },
    { name: 'Jake Hensley', color: '#FFA500' },
    { name: 'Jesse Garcia', color: '#3BB143' },
    { name: 'Emma Shum', color: '#d4878f' },
    { name: 'Matthew Egg', color: '#7E1B2F' },
    { name: 'Wyatt Bracy', color: '#080808', sx: { textShadow: '0 0 2px rgba(0,0,0), 0 0 20px rgba(220,220,220,1)' } },
    { name: 'Xavier Galanes', color: '#6c25be' },
    { name: 'Jaden Zhou', color: '#34568B' },
    { name: 'Alexander Kylander-Kreiner', color: '#82EEFD' },
    { name: 'Vincent Demaisip', color: '#ebb135' },
    { name: 'Daniel Ma', color: '#ffb4e8' },
    { name: 'Yulan Wang', color: '#D4E6F1' },
    { name: 'Aarush Garg', color: '#40E0D0' },
    { name: 'Waverly Hassman', color: '#CBC3E3' },
    { name: 'Akul Aggarwal', color: '#cc34eb' },
    { name: 'Rebecca Lee', color: '#87c2fa' },
    { name: 'Jake Langlois', color: '#588BAE' },
    { name: 'Caio DaSilva', color: '#290ED2' },
    { name: 'Aahil Nishad', color: '#5E9E82' },
    { name: 'Anya Dasgupta', color: '#e37fc0' },
    { name: 'Ben Marler', color: '#a300a3' },
    { name: 'Alan Eng', color: '#0B66E4' },
    { name: 'Alexander Schinkmann-Bonias', color: '#d3d3d3' },
    { name: 'Aditya Boddepalli', color: '#00FFFF' },
    { name: 'Sarah Zhang', color: '#CCC8FF' },
    { name: 'Rup Jaisinghani', color: '#065535' },
    { name: 'Jack Dreifus', color: '#014421' },
    { name: 'Vinay Pillai', color: '#42458e' },
    { name: 'Aaron Zhou', color: '#BAB86C' },
    { name: 'Benjamin Kataoka', color: '#38FF87' },
    { name: 'Meggan Shvartsberg', color: '#00DBFF' },
    { name: 'Visisht Kamalapuram', color: '#3083AA' },
    { name: 'Jay Jung', color: '##344739' },
    { name: 'Elton Yu', color: '#f202a2' },
    { name: 'Raphael Bessin', color: '#14855fff' },
    { name: 'Will Anderson', color: '#ebb145' },
    { name: 'Alex Park', color: '#CCCCFF' },
    {
      name: 'Yipeng (Andrew) Wang',
      color: 'transparent',
      sx: {
        background: 'linear-gradient(90deg, rgba(255,0,0,1) 0%, rgba(255,0,243,1) 50%, rgba(164,0,255,1) 100%);',
        '-webkit-background-clip': 'text'
      }
    },
    { name: 'Chris Pyle', color: '#ADD8E6' },
    { name: 'Zachary Wen', color: '#4169e1' },
    { name: 'Abner Solomon', color: '#9B5BE3' },
    { name: 'Armaan Mehra', color: '#0B66E5' },
    { name: 'Caden Weaver', color: '#E6FFFD' },
    {
      name: 'Tanisha Rajgor',
      color: '#e3ddfb',
      sx: { textShadow: '0 0 2px rgba(0, 0, 0, 0.4), 0 0 5px rgba(180, 160, 255, 0.8)' }
    },
    { name: 'Jhonyel Galvis', color: '#00FFF' },
    { name: 'Arav Goyal', color: '#6223de' },
    { name: 'Gayathri Ramakrishnan', color: '#47186e' },
    { name: 'Xander Hoke', color: '#C50D93' },
    { name: 'Claire Hendershot', color: '#008080' },
    { name: 'Marcus Yi', color: '#FFFFFF' },
    { name: 'Brendan Keefe', color: '#1370e1' },
    { name: 'Alex Dong', color: '#5d42f5' },
    { name: 'Chris Li', color: '#5d42f5' },
    { name: 'Kenneth Aldridge', color: '#E70D0D' },
    { name: 'Nishanth Chinnadurai', color: '#8E6B9F' },
    { name: 'Nicholas Yokaitis', color: '#475380' },
    { name: 'Eric Yao', color: '#a5ff38' },
    { name: 'Haylie Pedersen', color: '#368048' },
    { name: 'Kinsey Bellerose', color: '#3281a8' },
    { name: 'Tyler Morrill', color: '#4a881b' },
    { name: 'Kyan Barker', color: '#5d42f5' },
    { name: 'Haiden Busick-Warner', color: '#FF33FD' },
    { name: 'Jason Kuo', color: '#a200ff' },
    { name: 'Wilson Wei', color: '#008000' },
    { name: 'Thanin Kongkiatsophon', color: '#15B392' },
    { name: 'Abhinav Gonthina', color: '#6495ED' },
    { name: 'Aryan Gupta', color: '#5a4094' },
    { name: 'Shiven Ajwaliya', color: '#FF6600' },
    { name: 'Lisa Wan', color: '#CCCCFF' },
    { name: 'Aidan Wong', color: '#4284f5' },
    { name: 'Joshua Sharma', color: '#50C878' },
    { name: 'Sarah Taylor', color: '#278f4b' },
    { name: 'Shrey Agarwal', color: '#800080' },
    { name: 'Amber Friar', color: '#F5A9B8' },
    { name: 'Kaung Mo', color: '#9a1115' },
    { name: 'Mae Balesterri', color: '#7fb2bc' },
    { name: 'Nigel Purvis', color: '#E2725B' },
    {
      name: 'Joshua Goldberg',
      color: 'transparent',
      sx: {
        background: 'linear-gradient(90deg, red, orange, yellow, green, blue, indigo, violet, red)',
        '-webkit-background-clip': 'text',
        backgroundSize: '400% 400%',
        animation: 'rainbowGradient 12s infinite linear',
        '@keyframes rainbowGradient': {
          '0%': { backgroundPosition: '400% 200%' },
          '100%': { backgroundPosition: '0% 200%' }
        }
      }
    },
    {
      name: 'Christopher DiCono',
      color: '#00FF00',
      sx: { textShadow: '0 0 5px #00FF00, 0 0 10px #00FF00, 0 0 20px #00FF00' }
    },
    { name: 'Ricardo Landeros', color: '#3221ed' },
    { name: 'Mihika Chalasani', color: '#a2d2ff' },
    {
      name: 'Edison Kwok',
      color: 'transparent',
      sx: {
        background: 'linear-gradient(45deg,rgb(115, 255, 232) 0%,rgb(45, 94, 255) 11%,rgb(211, 89, 255) 80%)',
        '-webkit-background-clip': 'text'
      }
    },
    { name: 'Maddy Nenninger', color: '#70d489' },
    { name: 'Gauri Rajesh', color: '#94C973' },
    { name: 'Steph Sayegh', color: '#006400' },
    {
      name: 'Mardan Mahmut',
      color: 'transparent',
      sx: {
        textShadow: '0 0 5px rgba(255, 60, 255, 1), 0 0 10px rgb(25, 169, 202), 0 0 20px rgba(60, 255, 255, 1)',
        background: 'linear-gradient(90deg, white, pink, red, violet, blue, violet, red, pink, white)',
        '-webkit-background-clip': 'text',
        backgroundSize: '400% 400%',
        animation: 'gradient 10s infinite linear',
        '@keyframes gradient': {
          '0%': { backgroundPosition: '400% 200%' },
          '100%': { backgroundPosition: '0% 200%' }
        }
      }
    },
    { name: 'Edgar Buttner', color: '#9E9764' },
    {
      name: 'John Cassidy',
      color: '#8378ffff',
      sx: {
        textShadow: '0px 0px 10px rgba(195, 165, 193, 1)'
      }
    },
    { name: 'Gahan Patel', color: '#0000FF' },
    { name: 'Mimo Olowu', color: 'white', sx: { px: 1, backgroundColor: '#ac59eb', borderRadius: 2 } },
    { name: 'Saul Manzanares', color: '#AF34FA' },
    { name: 'Richard Feng', color: '#FFFF', sx: { textShadow: '0 0 2px rgba(0,26,255), 0 0 5px rgba(255,255,255)' } },
    {
      name: 'Samuel Shrestha',
      color: '#be0000',
      sx: {
        textShadow: '0 0 6px rgba(190, 0, 0, 0.9), 0 0 14px rgba(190, 0, 0, 0.6)',
        animation: 'sam-glow 2.6s ease-in-out infinite',
        '@keyframes sam-glow': {
          '0%': { textShadow: '0 0 4px rgba(190, 0, 0, 0.7), 0 0 10px rgba(190, 0, 0, 0.4)' },
          '50%': { textShadow: '0 0 10px rgba(190, 0, 0, 1), 0 0 22px rgba(190, 0, 0, 0.95)' },
          '100%': { textShadow: '0 0 4px rgba(190, 0, 0, 0.7), 0 0 10px rgba(190, 0, 0, 0.4)' }
        }
      }
    },
    {
      name: 'Anthony Basko',
      color: '#c0aed0ff',
      sx: {
        textShadow: '0px 0px 3px rgba(152, 119, 233, 1), 0px .5px rgba(53, 37, 66, 1)'
      }
    },
    {
      name: 'Santiago Ordonez Merizalde',
      color: 'transparent',
      sx: {
        textShadow: `
          0 0 8px rgba(180, 0, 255, 0.8),
          0 0 15px rgba(140, 0, 255, 0.6),
          0 0 25px rgba(200, 100, 255, 0.5)
        `,
        background: 'linear-gradient(90deg, #d9a7ff, #b58eff, #7f6fff, #b58eff, #d9a7ff)',
        '-webkit-background-clip': 'text',
        backgroundSize: '300% 300%',
        animation: 'purpleFlow 6s ease-in-out infinite',
        '@keyframes purpleFlow': {
          '0%': { backgroundPosition: '0% 50%' },
          '50%': { backgroundPosition: '100% 50%' },
          '100%': { backgroundPosition: '0% 50%' }
        },
        filter: 'drop-shadow(0 0 4px rgba(190, 80, 255, 0.6))'
      }
    },
    {
      name: 'Tony Feng',
      color: 'transparent',
      sx: {
        textShadow: '0 0 5px #a7f3eaff, 0 0 10px #fb99e9ff, 0 0 30px #97eb97ff',
        background: 'linear-gradient(90deg, white, violet, blue, red, white)',
        '-webkit-background-clip': 'text',
        backgroundSize: '800% 800%',
        animation: 'gradient 30s infinite linear',
        '@keyframes gradient': {
          '0%': { backgroundPosition: '400% 200%' },
          '100%': { backgroundPosition: '0% 200%' }
        }
      }
    },
    { name: 'Josh Len', color: '#000000ff' },
    { name: 'Deepika Arulselvan', color: '#ad56fe' },
    { name: 'Grace Theobald', color: '#537c2c' },
    { name: 'Jasper Pinkus', color: '#276221' },
    { name: 'Hamilton LaPides', color: '#55a50a' },
    { name: 'Sara Johnson', color: '#ffff99' },
    { name: 'Lucas Nussbaum', color: '#135DF0' },
    { name: 'Abhishek Vijay', color: '#4287f5' },
    { name: 'Kidus Desalegn', color: '#B027F5' },

    { name: 'Arav Thikekar', color: '#3127f5' },

    { name: 'Naman Patel', color: '#27f5a9ff' },
    {
      name: 'Ethan Chen',
      color: '#ffffff',
      sx: {
        background: 'linear-gradient(90deg, #9966CC, #8A2BE2, #BA55D3)',
        borderRadius: '14px',
        padding: '0 8px'
      }
    },
    { name: 'Kidus Desalegn', color: '#B027F5' },
    {
      name: 'John Frederick Harrison',
      color: 'transparent',
      sx: {
        background:
          'linear-gradient(to right, #aaaaaa 20%, #dd5421 20%, #dd5421 41%, #aaaaaa 40%, #aaaaaa 62%, #dd5421 62%)',
        '-webkit-background-clip': 'text'
      }
    },
    { name: 'Arya Baviskar', color: '#92b5ed' },
    { name: 'Udhaya Bhuvanesh', color: '#B57EDC' },
    { name: 'Raymond Liu', color: '#3252df' },
    { name: 'Reem Alsheikh-Ali', color: '#57d87e' },
    { name: 'Kaitlyn Dyer', color: '#89CFF0' },
    { name: 'Hritik Sethiya', color: '#1E90FF' },
    { name: 'Audrey Tung', color: '#3bb5d6' }
  ];

  const snark = ['Add your name!', "Shouldn't you do it yourself?", 'Seriously', 'go', 'do', 'it'];
  const [displaySnark, setDisplaySnark] = useState(0);
  // "displaySnark" is a variable and we're using it as a counter -- 0 is the initial state
  // every time the button is clicked below we will increment it
  // we define it with the "useState" React "hook" designating it as a special variable that re-renders the view when changed.

  // below we build and return what is shown on the page (minus the top bar and side bar)
  // inside a PageBlock component, we map the names list from above into components to display each name.
  // under that is a button that changes its display based on "displaySnark" whenever it is clicked.
  return (
    <PageLayout title="Credits">
      <PageBlock>
        <Grid container spacing={2}>
          {names.map((item) => (
            <Grid item>
              <Typography variant="body1" color={item.color} sx={item.sx}>
                {item.name}
              </Typography>
            </Grid>
          ))}
        </Grid>
      </PageBlock>
      <div style={{ justifyContent: 'center', display: 'flex' }}>
        <NERButton variant="contained" onClick={() => setDisplaySnark(displaySnark + 1)}>
          {displaySnark < snark.length ? snark[displaySnark] : '>:('}
        </NERButton>
      </div>
    </PageLayout>
  );
};

export default CreditsPage;
